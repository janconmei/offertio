<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Organisation } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Card from '$lib/components/ui/card';
	import FileUpload from '$lib/components/FileUpload.svelte';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import {
		COUNTRIES,
		NAME_FORMATS,
		NET_RATES_ISSUE,
		VAT_RATES,
		compactIban as compact,
		groupIban,
		ibanHint as hintFor,
		ibanLooksWrong as looksWrong,
		netTaxRates,
		paymentTermsIssue
	} from '$lib/settings/organisation-fields';

	let { organisation }: { organisation: Organisation } = $props();
	const initial = untrack(() => organisation);

	let name = $state(initial.name);
	let street = $state(initial.street);
	let postalCode = $state(initial.postalCode);
	let city = $state(initial.city);
	let country = $state(initial.country);
	let email = $state(initial.email);
	let phone = $state(initial.phone ?? '');
	let website = $state(initial.website ?? '');
	let iban = $state(groupIban(initial.iban ?? ''));
	let vatLiable = $state(initial.vatLiable);
	let vatNumber = $state(initial.vatNumber ?? '');
	let vatMethod = $state(initial.vatMethod ?? 'effective');
	let netTaxRate1 = $state(initial.netTaxRates?.[0]?.toString() ?? '');
	let netTaxRate2 = $state(initial.netTaxRates?.[1]?.toString() ?? '');
	let vatAccountingBasis = $state(initial.vatAccountingBasis ?? 'agreed');
	let defaultVatRate = $state(String(initial.defaultVatRate));
	let defaultPaymentTermsDays = $state(String(initial.defaultPaymentTermsDays));
	let roundTotalTo5 = $state(initial.roundTotalTo5);
	let pdfSenderNameFormat = $state(initial.pdfSenderNameFormat);
	let pdfQrCreditorFormat = $state(initial.pdfQrCreditorFormat);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let logoVersion = $state(0);

	async function removeLogo() {
		const ok = await confirmDialog({
			title: 'Logo entfernen?',
			confirmLabel: 'Entfernen',
			destructive: true
		});
		if (!ok) return;
		try {
			await api.delete('/organisation/logo');
			toast.success('Logo entfernt');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Entfernen fehlgeschlagen');
		}
	}

	const problems = $derived(
		[
			!name.trim() && 'Firmenname',
			!street.trim() && 'Strasse',
			!postalCode.trim() && 'PLZ',
			!city.trim() && 'Ort',
			!email.trim() && 'E-Mail',
			!iban.trim() && 'IBAN (für Rechnungen)'
		].filter(Boolean) as string[]
	);

	const compactIban = $derived(compact(iban));
	const ibanChanged = $derived(compactIban !== (organisation.iban ?? '').replace(/\s/g, ''));
	const ibanLooksWrong = $derived(looksWrong(compactIban, ibanChanged));
	const ibanHint = $derived(hintFor(compactIban, organisation.iban, organisation.ibanKind));

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		error = null;
		const terms = defaultPaymentTermsDays.trim();
		const termsIssue = paymentTermsIssue(terms);
		if (termsIssue) {
			error = termsIssue;
			return;
		}
		const useNetRates = vatLiable && vatMethod === 'net_tax_rate';
		const { rates, valid: ratesValid } = netTaxRates(netTaxRate1, netTaxRate2);
		if (useNetRates && !ratesValid) {
			error = NET_RATES_ISSUE;
			return;
		}
		if (vatLiable !== organisation.vatLiable) {
			const ok = await confirmDialog({
				title: vatLiable ? 'MWST aktivieren' : 'MWST deaktivieren',
				description: vatLiable
					? 'Neue Dokumente weisen ab jetzt die Mehrwertsteuer aus.'
					: 'Neue Dokumente weisen keine Mehrwertsteuer mehr aus. MWST-Nummer und Abrechnungsangaben werden entfernt.',
				confirmLabel: vatLiable ? 'MWST aktivieren' : 'MWST deaktivieren',
				destructive: !vatLiable
			});
			if (!ok) return;
		}
		busy = true;
		try {
			await api.patch('/organisation', {
				name: name.trim(),
				street: street.trim(),
				postalCode: postalCode.trim(),
				city: city.trim(),
				country,
				email: email.trim(),
				phone: phone.trim() || null,
				website: website.trim() || null,
				iban: compactIban || null,
				vatLiable,
				vatNumber: vatLiable && vatNumber.trim() ? vatNumber.trim() : null,
				vatMethod: vatLiable ? vatMethod : null,
				netTaxRates: useNetRates ? rates : null,
				vatAccountingBasis: vatLiable ? vatAccountingBasis : null,
				defaultVatRate: Number(defaultVatRate),
				defaultPaymentTermsDays: Number(terms),
				roundTotalTo5,
				pdfSenderNameFormat,
				pdfQrCreditorFormat
			});
			toast.success('Einstellungen gespeichert');
			await invalidateAll();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<form class="grid gap-6 lg:grid-cols-3" onsubmit={submit}>
	<div class="space-y-6 lg:col-span-2">
		<Card.Root>
			<Card.Header
				><Card.Title>Absender</Card.Title><Card.Description
					>Erscheint auf allen Dokumenten und im QR-Zahlteil.</Card.Description
				></Card.Header
			>
			<Card.Content class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="orgName">Firmenname</Label><Input id="orgName" bind:value={name} required />
				</div>
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="orgStreet">Strasse und Nr.</Label><Input id="orgStreet" bind:value={street} />
				</div>
				<div class="grid grid-cols-[6rem_1fr] gap-4 sm:col-span-2">
					<div class="space-y-1.5">
						<Label for="orgZip">PLZ</Label><Input id="orgZip" bind:value={postalCode} />
					</div>
					<div class="space-y-1.5">
						<Label for="orgCity">Ort</Label><Input id="orgCity" bind:value={city} />
					</div>
				</div>
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="orgCountry">Land</Label>
					<NativeSelect id="orgCountry" bind:value={country}>
						{#each COUNTRIES as c (c.value)}<option value={c.value}>{c.label}</option>{/each}
					</NativeSelect>
				</div>
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header><Card.Title>Kontakt</Card.Title></Card.Header>
			<Card.Content class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="orgEmail">E-Mail</Label><Input
						id="orgEmail"
						type="email"
						bind:value={email}
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="orgPhone">Telefon</Label><Input id="orgPhone" type="tel" bind:value={phone} />
				</div>
				<div class="space-y-1.5">
					<Label for="orgWeb">Website</Label><Input
						id="orgWeb"
						inputmode="url"
						bind:value={website}
					/>
				</div>
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header><Card.Title>Zahlung</Card.Title></Card.Header>
			<Card.Content class="grid gap-4 sm:grid-cols-2">
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="orgIban">IBAN oder QR-IBAN</Label>
					<Input
						id="orgIban"
						class="font-mono tracking-wide"
						bind:value={iban}
						onblur={() => (iban = groupIban(iban))}
						placeholder="CH00 0000 0000 0000 0000 0"
						autocomplete="off"
						spellcheck={false}
					/>
					<p class="text-xs {ibanLooksWrong ? 'text-destructive-ink' : 'text-muted-foreground'}">
						{ibanHint}
					</p>
				</div>
				<div class="space-y-1.5">
					<Label for="orgTerms">Zahlungsfrist (Tage)</Label><Input
						id="orgTerms"
						inputmode="numeric"
						autocomplete="off"
						class="text-right tabular-nums"
						bind:value={defaultPaymentTermsDays}
					/>
				</div>
				<label class="flex items-center gap-2 text-sm sm:col-span-2"
					><input type="checkbox" bind:checked={roundTotalTo5} /> Total auf 5 Rappen runden</label
				>
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header><Card.Title>Mehrwertsteuer</Card.Title></Card.Header>
			<Card.Content class="grid gap-4 sm:grid-cols-2">
				<label class="flex items-start gap-2 text-sm sm:col-span-2">
					<input type="checkbox" class="mt-0.5" bind:checked={vatLiable} />
					<span>
						Mehrwertsteuerpflichtig
						<span class="block text-xs text-muted-foreground"
							>Für in der Schweiz MWST-registrierte Unternehmen. Neue Dokumente weisen die MWST aus.</span
						>
					</span>
				</label>
				{#if vatLiable}
					<div class="space-y-1.5">
						<Label for="orgVatNo">MWST-Nummer</Label><Input
							id="orgVatNo"
							bind:value={vatNumber}
							required
							placeholder="CHE-123.456.789 MWST"
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="orgVatRate">Standardsatz</Label>
						<NativeSelect id="orgVatRate" bind:value={defaultVatRate}>
							{#each VAT_RATES as r (r.value)}<option value={r.value}>{r.label}</option>{/each}
						</NativeSelect>
					</div>
					<div class="space-y-1.5">
						<Label for="orgVatMethod">Abrechnungsmethode</Label>
						<NativeSelect id="orgVatMethod" bind:value={vatMethod}>
							<option value="effective">Effektiv</option><option value="net_tax_rate"
								>Saldosteuersatz</option
							>
						</NativeSelect>
					</div>
					<div class="space-y-1.5">
						<Label for="orgVatBasis">Abrechnungsart</Label>
						<NativeSelect id="orgVatBasis" bind:value={vatAccountingBasis}>
							<option value="agreed">Vereinbart (Rechnungsdatum)</option><option value="received"
								>Vereinnahmt (Zahlungsdatum)</option
							>
						</NativeSelect>
					</div>
					{#if vatMethod === 'net_tax_rate'}
						<div class="space-y-1.5">
							<Label for="orgNetRate1">Saldosteuersatz 1 (%)</Label><Input
								id="orgNetRate1"
								inputmode="decimal"
								autocomplete="off"
								class="text-right tabular-nums"
								required
								bind:value={netTaxRate1}
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="orgNetRate2">Saldosteuersatz 2 (%, optional)</Label><Input
								id="orgNetRate2"
								inputmode="decimal"
								autocomplete="off"
								class="text-right tabular-nums"
								bind:value={netTaxRate2}
							/>
						</div>
					{/if}
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root>
			<Card.Header>
				<Card.Title>Darstellung im PDF</Card.Title>
				<Card.Description>Der Name der Person stammt aus deinem Profil.</Card.Description>
			</Card.Header>
			<Card.Content class="grid gap-4 sm:grid-cols-2">
				<div class="sm:col-span-2">
					<p class="text-sm font-medium">Logo</p>
					<div class="mt-2 flex flex-wrap items-center gap-3">
						{#if organisation.logoFileId}
							<!-- White on purpose: it previews the logo on PDF paper, dark logos would vanish otherwise. -->
							<img
								src="/api/v1/organisation/logo?v={logoVersion}"
								alt="Aktuelles Logo"
								class="h-16 max-w-48 rounded-xl border border-border bg-white object-contain p-1"
							/>
						{:else}
							<span class="text-sm text-muted-foreground">Kein Logo</span>
						{/if}
						<FileUpload
							path="/organisation/logo"
							label={organisation.logoFileId ? 'Logo ersetzen' : 'Logo hochladen'}
							accept="image/png,image/jpeg"
							maxBytes={2 * 1024 * 1024}
							dropzone
							onuploaded={async () => {
								logoVersion += 1;
								await invalidateAll();
							}}
						/>
						{#if organisation.logoFileId}
							<Button
								type="button"
								size="sm"
								variant="ghost"
								class="text-destructive hover:text-destructive"
								onclick={removeLogo}>Entfernen</Button
							>
						{/if}
					</div>
					<p class="mt-1 text-xs text-muted-foreground">
						PNG oder JPEG, max. 2 MB. Wird sofort gespeichert.
					</p>
				</div>
				<div class="space-y-1.5">
					<Label for="orgSender">Absenderzeile</Label>
					<NativeSelect id="orgSender" bind:value={pdfSenderNameFormat}>
						{#each NAME_FORMATS as f (f.value)}<option value={f.value}>{f.label}</option>{/each}
					</NativeSelect>
				</div>
				<div class="space-y-1.5">
					<Label for="orgCreditor">Zahlungsempfänger im QR-Teil</Label>
					<NativeSelect id="orgCreditor" bind:value={pdfQrCreditorFormat}>
						{#each NAME_FORMATS as f (f.value)}<option value={f.value}>{f.label}</option>{/each}
					</NativeSelect>
				</div>
			</Card.Content>
		</Card.Root>
	</div>

	<div class="space-y-4 lg:sticky lg:top-6 lg:self-start">
		<Card.Root>
			<Card.Header><Card.Title>Bereit zum Verrechnen?</Card.Title></Card.Header>
			<Card.Content class="text-sm">
				{#if problems.length === 0}
					<p class="text-success-ink">Alle Angaben für Offerten und Rechnungen sind da.</p>
				{:else}
					<p class="mb-2 text-muted-foreground">Es fehlt noch:</p>
					<ul class="list-inside list-disc">
						{#each problems as p (p)}<li>{p}</li>{/each}
					</ul>
				{/if}
			</Card.Content>
		</Card.Root>
		{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
		<Button type="submit" class="w-full" disabled={busy}
			>{busy ? 'Speichern …' : 'Speichern'}</Button
		>
	</div>
</form>
