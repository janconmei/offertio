<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { Organisation } from '$lib/api/types';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import { createAutosave, type AutosaveState } from '$lib/setup/autosave';
	import { serverFieldHints, vatSave } from '$lib/setup/fields';
	import { VAT_RATES } from '$lib/settings/organisation-fields';
	import SetupSaveStatus from './SetupSaveStatus.svelte';

	let {
		organisation,
		onsaved
	}: { organisation: Organisation; onsaved: (organisation: Organisation) => void } = $props();

	const initial = untrack(() => organisation);
	let vatLiable = $state(initial.vatLiable);
	let vatNumber = $state(initial.vatNumber ?? '');
	let defaultVatRate = $state(String(initial.defaultVatRate));
	let vatMethod = $state<'effective' | 'net_tax_rate'>(initial.vatMethod ?? 'effective');
	let netTaxRate1 = $state(initial.netTaxRates?.[0]?.toString() ?? '');
	let netTaxRate2 = $state(initial.netTaxRates?.[1]?.toString() ?? '');
	let hints = $state<Record<string, string>>({});
	let problem = $state<string | null>(null);
	let status = $state<AutosaveState>('idle');
	// Re-rendered when a confirmation is declined, so the radio returns to the actual state.
	let choiceKey = $state(0);

	const autosave = createAutosave({
		onstate: (s) => (status = s),
		save: async () => {
			const { payload, hints: local } = vatSave({
				vatLiable,
				vatNumber,
				defaultVatRate,
				vatMethod,
				netTaxRate1,
				netTaxRate2
			});
			hints = local;
			if (!payload) return Object.keys(local).length === 0;
			try {
				const updated = await api.patch<Organisation>('/organisation', payload);
				problem = null;
				onsaved(updated);
				return true;
			} catch (e) {
				const fromServer = e instanceof ApiError ? serverFieldHints(e.body.details) : {};
				hints = { ...local, ...fromServer };
				if (Object.keys(fromServer).length === 0)
					problem = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
				return false;
			}
		}
	});

	async function setLiable(value: boolean) {
		if (value === vatLiable) return;
		// Only an existing setup is at risk; turning it on here is the point of the step.
		if (!value && organisation.vatLiable) {
			const ok = await confirmDialog({
				title: 'MWST deaktivieren',
				description:
					'Neue Dokumente weisen keine Mehrwertsteuer mehr aus. MWST-Nummer und Abrechnungsangaben werden entfernt.',
				confirmLabel: 'MWST deaktivieren',
				destructive: true
			});
			if (!ok) {
				choiceKey += 1;
				return;
			}
		}
		vatLiable = value;
		autosave.schedule();
	}

	onDestroy(() => void autosave.flush());
	export const flush = () => autosave.flush();
</script>

<form class="space-y-6" oninput={() => autosave.schedule()} onsubmit={(e) => e.preventDefault()}>
	<Card.Root>
		<Card.Header>
			<Card.Title>Bist du mehrwertsteuerpflichtig?</Card.Title>
			<Card.Description>
				Ab 100’000 Franken Jahresumsatz musst du dich anmelden, darunter ist es freiwillig. Bist du
				nicht angemeldet, wählst du Nein: Dann steht auf deinen Dokumenten keine Mehrwertsteuer.
			</Card.Description>
		</Card.Header>
		<Card.Content>
			{#key choiceKey}
				<fieldset class="grid grid-cols-2 gap-2">
					<legend class="sr-only">Mehrwertsteuerpflicht</legend>
					{#each [{ value: false, label: 'Nein, nicht pflichtig' }, { value: true, label: 'Ja, pflichtig' }] as choice (choice.label)}
						<label
							data-slot="choice-card"
							class="flex min-h-14 cursor-pointer items-center justify-center rounded-xl border border-input bg-card px-2 py-3 text-center text-sm shadow-xs transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/30 dark:bg-input/30"
						>
							<input
								type="radio"
								class="sr-only"
								name="vatLiable"
								checked={vatLiable === choice.value}
								onchange={() => void setLiable(choice.value)}
							/>
							{choice.label}
						</label>
					{/each}
				</fieldset>
			{/key}
		</Card.Content>
	</Card.Root>

	{#if vatLiable}
		<Card.Root>
			<Card.Header>
				<Card.Title>Deine MWST-Angaben</Card.Title>
				<Card.Description
					>Die Nummer erscheint auf jedem Dokument. Die Methode und die Abrechnung betreffen nur
					deinen Abschluss.</Card.Description
				>
			</Card.Header>
			<Card.Content class="grid gap-4">
				<div class="space-y-1.5">
					<Label for="setupVatNo">MWST-Nummer</Label>
					<Input
						id="setupVatNo"
						placeholder="CHE-123.456.789 MWST"
						bind:value={vatNumber}
						aria-invalid={hints['vatNumber'] ? true : undefined}
						aria-describedby="setupVatNoHint"
					/>
					<p
						id="setupVatNoHint"
						class="text-xs {hints['vatNumber'] ? 'text-destructive-ink' : 'text-muted-foreground'}"
					>
						{hints['vatNumber'] ?? 'So, wie sie im Handelsregister oder bei der ESTV steht.'}
					</p>
				</div>
				<div class="space-y-1.5">
					<Label for="setupVatRate">Üblicher Satz</Label>
					<NativeSelect id="setupVatRate" bind:value={defaultVatRate}>
						{#each VAT_RATES as r (r.value)}<option value={r.value}>{r.label}</option>{/each}
					</NativeSelect>
					<p class="text-xs text-muted-foreground">
						Normalsatz 8.1%, Beherbergung 3.8%, reduziert 2.6%. Du kannst ihn pro Position ändern.
					</p>
				</div>
				<div class="space-y-1.5">
					<Label for="setupVatMethod">Abrechnungsmethode</Label>
					<NativeSelect id="setupVatMethod" bind:value={vatMethod}>
						<option value="effective">Effektiv</option>
						<option value="net_tax_rate">Saldosteuersatz</option>
					</NativeSelect>
					<p class="text-xs text-muted-foreground">
						Effektiv rechnest du jede Steuer genau ab. Beim Saldosteuersatz zahlst du einen festen
						Prozentsatz deines Umsatzes. Auf dem Dokument ändert das nichts.
					</p>
				</div>
				{#if vatMethod === 'net_tax_rate'}
					<div class="grid gap-4 sm:grid-cols-2">
						<div class="space-y-1.5">
							<Label for="setupNetRate1">Saldosteuersatz 1 (%)</Label>
							<Input
								id="setupNetRate1"
								inputmode="decimal"
								autocomplete="off"
								class="text-right tabular-nums"
								bind:value={netTaxRate1}
								aria-invalid={hints['netTaxRate'] ? true : undefined}
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="setupNetRate2"
								>Saldosteuersatz 2 (%) <span class="text-muted-foreground">(optional)</span></Label
							>
							<Input
								id="setupNetRate2"
								inputmode="decimal"
								autocomplete="off"
								class="text-right tabular-nums"
								bind:value={netTaxRate2}
							/>
						</div>
						{#if hints['netTaxRate']}
							<p class="text-xs text-destructive-ink sm:col-span-2">{hints['netTaxRate']}</p>
						{/if}
					</div>
				{/if}
				<p class="text-xs text-muted-foreground">
					Vorbelegt ist die vereinbarte Abrechnung (nach Rechnungsdatum). Du kannst das in den
					Einstellungen ändern.
				</p>
			</Card.Content>
		</Card.Root>
	{/if}
	{#if problem}<p class="text-sm text-destructive-ink" role="alert">{problem}</p>{/if}
	<SetupSaveStatus state={status} />
</form>
