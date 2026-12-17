<script lang="ts">
	import { onDestroy, untrack } from 'svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { Organisation } from '$lib/api/types';
	import * as Card from '$lib/components/ui/card';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Switch } from '$lib/components/ui/switch';
	import { createAutosave, type AutosaveState } from '$lib/setup/autosave';
	import { paymentSave, serverFieldHints } from '$lib/setup/fields';
	import { groupIban, ibanKindHint } from '$lib/settings/organisation-fields';
	import SetupSaveStatus from './SetupSaveStatus.svelte';

	let {
		organisation,
		onsaved
	}: { organisation: Organisation; onsaved: (organisation: Organisation) => void } = $props();

	const initial = untrack(() => organisation);
	let iban = $state(groupIban(initial.iban ?? ''));
	let paymentTermsDays = $state(String(initial.defaultPaymentTermsDays));
	let roundTotalTo5 = $state(initial.roundTotalTo5);
	let hints = $state<Record<string, string>>({});
	let problem = $state<string | null>(null);
	let status = $state<AutosaveState>('idle');

	const kindMessage = $derived(hints['iban'] ? null : ibanKindHint(organisation.ibanKind));

	const autosave = createAutosave({
		onstate: (s) => (status = s),
		save: async () => {
			const { payload, hints: local } = paymentSave({ iban, paymentTermsDays, roundTotalTo5 });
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
			<Card.Title>IBAN oder QR-IBAN</Card.Title>
			<Card.Description>
				Deine IBAN kennst du aus dem E-Banking. Eine QR-IBAN ist eine zweite Kontonummer, die deine
				Bank dir auf Wunsch gibt, damit Zahlungen automatisch der richtigen Rechnung zugeordnet
				werden. Beide funktionieren. Weisst du nicht, welche du hast, nimm einfach die normale IBAN.
			</Card.Description>
		</Card.Header>
		<Card.Content class="space-y-1.5">
			<Label for="setupIban">IBAN</Label>
			<Input
				id="setupIban"
				class="font-mono tracking-wide"
				bind:value={iban}
				onblur={() => (iban = groupIban(iban))}
				placeholder="CH00 0000 0000 0000 0000 0"
				autocomplete="off"
				spellcheck={false}
				aria-invalid={hints['iban'] ? true : undefined}
				aria-describedby="setupIbanHint"
			/>
			<p
				id="setupIbanHint"
				class="text-xs {hints['iban'] ? 'text-destructive-ink' : 'text-muted-foreground'}"
			>
				{hints['iban'] ??
					kindMessage ??
					'Wird beim Tippen geprüft. Ohne IBAN lässt sich keine Rechnung finalisieren.'}
			</p>
		</Card.Content>
	</Card.Root>

	<Card.Root>
		<Card.Header><Card.Title>Zahlungsfrist und Rundung</Card.Title></Card.Header>
		<Card.Content class="grid gap-4 sm:grid-cols-2">
			<div class="space-y-1.5">
				<Label for="setupTerms">Zahlungsfrist in Tagen</Label>
				<Input
					id="setupTerms"
					inputmode="numeric"
					class="tabular-nums"
					bind:value={paymentTermsDays}
					aria-invalid={hints['paymentTermsDays'] ? true : undefined}
					aria-describedby="setupTermsHint"
				/>
				<p
					id="setupTermsHint"
					class="text-xs {hints['paymentTermsDays']
						? 'text-destructive-ink'
						: 'text-muted-foreground'}"
				>
					{hints['paymentTermsDays'] ?? 'Üblich sind 30 Tage.'}
				</p>
			</div>
			<div class="flex items-start gap-3 sm:col-span-2">
				<Switch
					id="setupRound"
					bind:checked={roundTotalTo5}
					onCheckedChange={() => autosave.schedule()}
					aria-describedby="setupRoundHint"
				/>
				<span class="space-y-1">
					<Label for="setupRound">Auf 5 Rappen runden</Label>
					<span id="setupRoundHint" class="block text-xs text-muted-foreground"
						>Der Endbetrag wird auf die nächsten 5 Rappen gerundet, wie es in der Schweiz üblich
						ist.</span
					>
				</span>
			</div>
		</Card.Content>
	</Card.Root>
	{#if problem}<p class="text-sm text-destructive-ink" role="alert">{problem}</p>{/if}
	<SetupSaveStatus state={status} />
</form>
