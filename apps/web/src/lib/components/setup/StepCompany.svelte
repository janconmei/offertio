<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { Organisation } from '$lib/api/types';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { createAutosave, type AutosaveState } from '$lib/setup/autosave';
	import { companySave, serverFieldHints } from '$lib/setup/fields';
	import { COUNTRIES } from '$lib/settings/organisation-fields';
	import SetupSaveStatus from './SetupSaveStatus.svelte';

	let {
		organisation,
		onsaved
	}: { organisation: Organisation; onsaved: (organisation: Organisation) => void } = $props();

	const initial = untrack(() => organisation);
	// Signup falls back to the e-mail address as name; that is a gap, not a name.
	let name = $state(initial.name === initial.email ? '' : initial.name);
	let street = $state(initial.street === '-' ? '' : initial.street);
	let postalCode = $state(initial.postalCode === '-' ? '' : initial.postalCode);
	let city = $state(initial.city === '-' ? '' : initial.city);
	let country = $state(initial.country);
	let email = $state(initial.email === 'unbekannt@example.invalid' ? '' : initial.email);
	let phone = $state(initial.phone ?? '');
	let website = $state(initial.website ?? '');
	let hints = $state<Record<string, string>>({});
	let problem = $state<string | null>(null);
	let status = $state<AutosaveState>('idle');

	const fields = () => ({ name, street, postalCode, city, country, email, phone, website });

	const autosave = createAutosave({
		onstate: (s) => (status = s),
		save: async () => {
			const { payload, hints: local } = companySave(fields());
			try {
				const updated = await api.patch<Organisation>('/organisation', payload);
				hints = local;
				problem = null;
				onsaved(updated);
				return Object.keys(local).length === 0;
			} catch (e) {
				const fromServer = e instanceof ApiError ? serverFieldHints(e.body.details) : {};
				hints = { ...local, ...fromServer };
				if (Object.keys(fromServer).length === 0)
					problem = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
				return false;
			}
		}
	});

	onDestroy(() => void autosave.flush());
	export const flush = () => autosave.flush();
</script>

<form oninput={() => autosave.schedule()} onsubmit={(e) => e.preventDefault()} class="space-y-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>Absender</Card.Title>
			<Card.Description
				>Steht oben rechts auf jedem Dokument und als Empfänger im QR-Zahlteil.</Card.Description
			>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="setupName">Firmenname</Label>
				<Input
					id="setupName"
					bind:value={name}
					autocomplete="organization"
					aria-invalid={hints['name'] ? true : undefined}
					aria-describedby="setupNameHint"
				/>
				<p
					id="setupNameHint"
					class="text-xs {hints['name'] ? 'text-destructive-ink' : 'text-muted-foreground'}"
				>
					{hints['name'] ??
						'Dein Firmen- oder Künstlername, so wie er auf der Rechnung stehen soll.'}
				</p>
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="setupStreet">Strasse und Nr.</Label>
				<Input id="setupStreet" bind:value={street} autocomplete="street-address" />
			</div>
			<div class="grid grid-cols-[6rem_1fr] gap-4 sm:col-span-2">
				<div class="space-y-1.5">
					<Label for="setupZip">PLZ</Label>
					<Input id="setupZip" bind:value={postalCode} autocomplete="postal-code" />
				</div>
				<div class="space-y-1.5">
					<Label for="setupCity">Ort</Label>
					<Input id="setupCity" bind:value={city} autocomplete="address-level2" />
				</div>
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="setupCountry">Land</Label>
				<NativeSelect id="setupCountry" bind:value={country}>
					{#each COUNTRIES as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
				</NativeSelect>
			</div>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header>
			<Card.Title>Kontakt</Card.Title>
			<Card.Description>Erscheint im Kopf des Dokuments, wenn du es ausfüllst.</Card.Description>
		</Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="setupEmail">E-Mail</Label>
				<Input
					id="setupEmail"
					type="email"
					autocomplete="email"
					bind:value={email}
					aria-invalid={hints['email'] ? true : undefined}
					aria-describedby="setupEmailHint"
				/>
				<p
					id="setupEmailHint"
					class="text-xs {hints['email'] ? 'text-destructive-ink' : 'text-muted-foreground'}"
				>
					{hints['email'] ?? 'Antworten auf deine Dokumente gehen an diese Adresse.'}
				</p>
			</div>
			<div class="space-y-1.5">
				<Label for="setupPhone">Telefon <span class="text-muted-foreground">(optional)</span></Label
				>
				<Input id="setupPhone" type="tel" autocomplete="tel" bind:value={phone} />
			</div>
			<div class="space-y-1.5">
				<Label for="setupWeb">Website <span class="text-muted-foreground">(optional)</span></Label>
				<Input id="setupWeb" inputmode="url" autocomplete="url" bind:value={website} />
			</div>
		</Card.Content>
	</Card.Root>
	{#if problem}<p class="text-sm text-destructive-ink" role="alert">{problem}</p>{/if}
	<SetupSaveStatus state={status} />
</form>
