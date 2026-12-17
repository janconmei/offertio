<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Client } from '$lib/api/types';
	import { parseChf, rappenToInput } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Card from '$lib/components/ui/card';
	import { Building2, User } from '@lucide/svelte';

	let {
		client = null,
		tagSuggestions = [],
		onsaved,
		oncancel
	}: {
		client?: Client | null;
		tagSuggestions?: string[];
		/** Set when the form is part of another flow: called instead of opening the client page. */
		onsaved?: (created: Client) => void | Promise<void>;
		oncancel?: () => void;
	} = $props();

	// The form owns its draft; the prop only seeds the initial values.
	// svelte-ignore state_referenced_locally
	const initial = client;
	// Migrated single names have no first name; those clients must stay editable.
	const firstNameOptional = initial?.type === 'individual' && !initial.firstName;
	const country = initial?.country ?? 'CH';

	let type = $state<'company' | 'individual'>(initial?.type ?? 'company');
	let name = $state(initial?.name ?? '');
	let firstName = $state(initial?.firstName ?? '');
	let lastName = $state(initial?.lastName ?? '');
	let street = $state(initial?.street ?? '');
	let postalCode = $state(initial?.postalCode ?? '');
	let city = $state(initial?.city ?? '');
	let email = $state(initial?.email ?? '');
	let phone = $state(initial?.phone ?? '');
	let website = $state(initial?.website ?? '');
	let vatNumber = $state(initial?.vatNumber ?? '');
	let tags = $state(initial?.tags.join(', ') ?? '');
	let notes = $state(initial?.notes ?? '');
	let hourlyRate = $state(rappenToInput(initial?.defaultHourlyRate));
	let paymentTerms = $state(initial?.defaultPaymentTermsDays?.toString() ?? '');
	let discountPct = $state(initial?.defaultDiscountPct?.toString() ?? '');
	let discountName = $state(initial?.defaultDiscountName ?? '');
	let saving = $state(false);
	let error = $state<string | null>(null);
	let errors = $state<Record<string, string>>({});

	const types = [
		{ value: 'company', label: 'Firma', icon: Building2 },
		{ value: 'individual', label: 'Privatperson', icon: User }
	] as const;

	const empty = (v: string) => (v.trim() === '' ? null : v.trim());
	const parsedTags = $derived(
		tags
			.split(',')
			.map((t) => t.trim())
			.filter(Boolean)
	);
	const remainingTags = $derived(tagSuggestions.filter((t) => !parsedTags.includes(t)));
	const addTag = (tag: string) => (tags = [...parsedTags, tag].join(', '));

	const invalid = (id: string) =>
		errors[id] ? { 'aria-invalid': true, 'aria-describedby': `${id}-error` } : {};

	function validate(): Record<string, string> {
		const found: Record<string, string> = {};
		if (type === 'company' && !name.trim()) found['name'] = 'Bitte den Firmennamen eingeben.';
		if (type === 'individual') {
			if (!firstName.trim() && !firstNameOptional)
				found['firstName'] = 'Bitte den Vornamen eingeben.';
			if (!lastName.trim()) found['lastName'] = 'Bitte den Nachnamen eingeben.';
		}
		const plz = postalCode.trim();
		if (!plz) found['postalCode'] = 'Bitte die PLZ eingeben.';
		// Only a changed value is checked: migrated clients must remain saveable.
		else if (country === 'CH' && plz !== initial?.postalCode && !/^\d{4}$/.test(plz))
			found['postalCode'] = 'Bitte eine vierstellige PLZ eingeben.';
		if (!city.trim()) found['city'] = 'Bitte den Ort eingeben.';
		if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()))
			found['email'] = 'Bitte eine gültige E-Mail-Adresse eingeben.';
		if (hourlyRate.trim()) {
			const rate = parseChf(hourlyRate);
			if (rate === null || rate < 0) found['hourlyRate'] = 'Bitte einen gültigen Betrag eingeben.';
		}
		if (paymentTerms.trim() && (!/^\d+$/.test(paymentTerms.trim()) || Number(paymentTerms) > 365))
			found['paymentTerms'] = 'Bitte ganze Tage von 0 bis 365 eingeben.';
		if (
			discountPct.trim() &&
			(!/^\d{1,3}([.,]\d{1,2})?$/.test(discountPct.trim()) ||
				Number(discountPct.replace(',', '.')) > 100)
		)
			found['discountPct'] = 'Bitte einen Wert von 0 bis 100 eingeben.';
		return found;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const form = event.currentTarget as HTMLFormElement;
		error = null;
		errors = validate();
		if (Object.keys(errors).length > 0) {
			await tick();
			form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
			return;
		}
		saving = true;
		const displayName =
			type === 'company' ? name.trim() : `${firstName.trim()} ${lastName.trim()}`.trim();
		const body = {
			type,
			name: displayName,
			companyName: type === 'company' ? displayName : null,
			firstName: type === 'individual' ? empty(firstName) : null,
			lastName: type === 'individual' ? empty(lastName) : null,
			street: empty(street),
			postalCode: postalCode.trim(),
			city: city.trim(),
			country,
			email: empty(email),
			phone: empty(phone),
			website: empty(website),
			vatNumber: empty(vatNumber),
			notes: empty(notes),
			tags: parsedTags,
			defaultHourlyRate: hourlyRate.trim() === '' ? null : parseChf(hourlyRate),
			defaultPaymentTermsDays: paymentTerms.trim() === '' ? null : Number(paymentTerms),
			defaultDiscountPct: discountPct.trim() === '' ? null : Number(discountPct.replace(',', '.')),
			// POST accepts only a string here; PATCH needs null to clear it.
			defaultDiscountName: empty(discountName) ?? (client ? null : undefined)
		};
		try {
			if (client) {
				await api.patch(`/clients/${client.id}`, body);
				toast.success('Kunde gespeichert');
				await goto(`/kunden/${client.id}`, { invalidateAll: true });
			} else {
				const created = await api.post<Client>('/clients', body);
				toast.success('Kunde angelegt');
				if (onsaved) await onsaved(created);
				else await goto(`/kunden/${created.id}`);
			}
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			saving = false;
		}
	}
</script>

{#snippet fieldError(id: string)}
	{#if errors[id]}<p id="{id}-error" class="text-xs text-destructive-ink">{errors[id]}</p>{/if}
{/snippet}

{#snippet req()}<span class="text-destructive-ink" aria-hidden="true">*</span>{/snippet}

<form
	class="max-w-3xl space-y-6"
	novalidate
	onsubmit={submit}
	oninput={(e) => delete errors[(e.target as HTMLElement).id]}
>
	<Card.Root>
		<Card.Header><Card.Title>Stammdaten</Card.Title></Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<fieldset class="sm:col-span-2">
				<legend class="mb-2 text-sm font-medium">Art</legend>
				<div class="grid grid-cols-2 gap-2 sm:max-w-sm">
					{#each types as option (option.value)}
						<label
							data-slot="choice-card"
							class="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-2 py-3 text-sm shadow-xs transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/30 dark:bg-input/30 has-checked:[&_svg]:text-primary"
						>
							<input
								type="radio"
								class="sr-only"
								name="type"
								value={option.value}
								bind:group={type}
							/>
							<option.icon class="size-5 text-muted-foreground" aria-hidden="true" />
							{option.label}
						</label>
					{/each}
				</div>
			</fieldset>
			{#if type === 'company'}
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="name" class="gap-1">Firmenname{@render req()}</Label>
					<Input id="name" bind:value={name} required {...invalid('name')} />
					{@render fieldError('name')}
				</div>
			{:else}
				<div class="space-y-1.5">
					<Label for="firstName" class="gap-1"
						>Vorname{#if !firstNameOptional}{@render req()}{/if}</Label
					>
					<Input
						id="firstName"
						bind:value={firstName}
						required={!firstNameOptional}
						{...invalid('firstName')}
					/>
					{@render fieldError('firstName')}
				</div>
				<div class="space-y-1.5">
					<Label for="lastName" class="gap-1">Nachname{@render req()}</Label>
					<Input id="lastName" bind:value={lastName} required {...invalid('lastName')} />
					{@render fieldError('lastName')}
				</div>
			{/if}
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="street">Strasse und Nummer</Label>
				<Input id="street" bind:value={street} />
			</div>
			<div class="grid grid-cols-[6rem_1fr] gap-4 sm:col-span-2">
				<div class="space-y-1.5">
					<Label for="postalCode" class="gap-1">PLZ{@render req()}</Label>
					<Input
						id="postalCode"
						bind:value={postalCode}
						required
						inputmode="numeric"
						{...invalid('postalCode')}
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="city" class="gap-1">Ort{@render req()}</Label>
					<Input id="city" bind:value={city} required {...invalid('city')} />
				</div>
				<div class="col-span-2 space-y-1 empty:hidden">
					{@render fieldError('postalCode')}{@render fieldError('city')}
				</div>
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header><Card.Title>Kontakt</Card.Title></Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="email">E-Mail</Label><Input
					id="email"
					type="email"
					bind:value={email}
					{...invalid('email')}
				/>
				{@render fieldError('email')}
			</div>
			<div class="space-y-1.5">
				<Label for="phone">Telefon</Label><Input id="phone" type="tel" bind:value={phone} />
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="website">Website</Label><Input
					id="website"
					inputmode="url"
					bind:value={website}
				/>
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header><Card.Title>Weitere Angaben</Card.Title></Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			{#if type === 'company' || initial?.vatNumber}
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="vatNumber">MWST-Nummer</Label><Input
						id="vatNumber"
						bind:value={vatNumber}
						placeholder="CHE-123.456.789 MWST"
					/>
				</div>
			{/if}
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="tags">Tags (kommagetrennt)</Label><Input id="tags" bind:value={tags} />
				{#if remainingTags.length > 0}
					<div class="-ml-2.5 flex flex-wrap gap-1">
						{#each remainingTags as tag (tag)}
							<Button type="button" size="xs" variant="ghost" onclick={() => addTag(tag)}
								>+ {tag}</Button
							>
						{/each}
					</div>
				{/if}
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="notes">Notizen</Label><Textarea id="notes" bind:value={notes} rows={3} />
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Vorbelegungen</Card.Title>
			<Card.Description>Gelten für neue Projekte und Dokumente dieses Kunden.</Card.Description>
		</Card.Header>
		<Card.Content class="grid grid-cols-2 items-end gap-4">
			<div class="space-y-1.5">
				<Label for="hourlyRate">Stundensatz (CHF)</Label><Input
					id="hourlyRate"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={hourlyRate}
					{...invalid('hourlyRate')}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="paymentTerms">Zahlungsfrist (Tage)</Label><Input
					id="paymentTerms"
					inputmode="numeric"
					autocomplete="off"
					placeholder="Standard"
					class="text-right tabular-nums"
					bind:value={paymentTerms}
					{...invalid('paymentTerms')}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="discountPct">Rabatt (%)</Label><Input
					id="discountPct"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={discountPct}
					{...invalid('discountPct')}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="discountName">Rabatt-Bezeichnung</Label><Input
					id="discountName"
					maxlength={100}
					placeholder="Stammkunde"
					bind:value={discountName}
				/>
			</div>
			<div class="col-span-2 space-y-1 empty:hidden">
				{@render fieldError('hourlyRate')}{@render fieldError('paymentTerms')}{@render fieldError(
					'discountPct'
				)}
			</div>
		</Card.Content>
	</Card.Root>

	<p class="text-xs text-muted-foreground">* Pflichtfeld</p>
	{#if error}
		<p class="text-sm text-destructive-ink" role="alert">{error}</p>
	{/if}
	<div class="flex gap-2">
		<Button type="submit" disabled={saving}>{saving ? 'Speichern …' : 'Speichern'}</Button>
		<Button
			type="button"
			variant="ghost"
			href={oncancel ? undefined : client ? `/kunden/${client.id}` : '/kunden'}
			onclick={oncancel}>Abbrechen</Button
		>
	</div>
</form>
