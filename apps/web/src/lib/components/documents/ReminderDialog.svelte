<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { parseChf, rappenToInput, todayZurich, REMINDER_LEVEL_LABELS } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		documentId,
		reference,
		level,
		onsaved
	}: {
		open?: boolean;
		documentId: string;
		/** Label of the invoice, e.g. "Rechnung INV-2026-001". */
		reference: string;
		level: number;
		onsaved: () => void | Promise<void>;
	} = $props();

	const DEFAULT_FEES: Record<number, number> = { 1: 0, 2: 2000, 3: 4000 };

	let issuedOn = $state(todayZurich());
	let dueOn = $state('');
	let fee = $state('');
	let text = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	function plusDays(iso: string, days: number): string {
		const d = new Date(`${iso}T12:00:00Z`);
		d.setUTCDate(d.getUTCDate() + days);
		return d.toISOString().slice(0, 10);
	}

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			issuedOn = todayZurich();
			dueOn = plusDays(issuedOn, 10);
			fee = rappenToInput(DEFAULT_FEES[level] ?? 0);
			text = '';
			error = null;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const feeRappen = parseChf(fee);
		if (feeRappen === null || feeRappen < 0) {
			error = 'Bitte eine gültige Gebühr eingeben (0 für keine).';
			return;
		}
		busy = true;
		error = null;
		try {
			await api.post(`/documents/${documentId}/reminders`, {
				issuedOn,
				dueOn,
				fee: feeRappen,
				...(text.trim() ? { text: text.trim() } : {})
			});
			toast.success(`${REMINDER_LEVEL_LABELS[level]} erstellt`);
			open = false;
			await onsaved();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{REMINDER_LEVEL_LABELS[level] ?? 'Mahnung'} erstellen</Dialog.Title>
			<Dialog.Description
				>Zu {reference}. Ohne eigenen Text wird die Vorlage aus den Einstellungen verwendet.</Dialog.Description
			>
		</Dialog.Header>
		<form class="grid gap-4 sm:grid-cols-3" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="remIssued">Datum</Label><Input
					id="remIssued"
					type="date"
					bind:value={issuedOn}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="remDue">Neue Frist</Label><Input
					id="remDue"
					type="date"
					min={issuedOn}
					bind:value={dueOn}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="remFee">Mahngebühr (CHF)</Label><Input
					id="remFee"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={fee}
				/>
			</div>
			<div class="space-y-1.5 sm:col-span-3">
				<Label for="remText">Mahntext (optional)</Label><Textarea
					id="remText"
					rows={4}
					bind:value={text}
				/>
			</div>
			{#if error}<p class="text-sm text-destructive-ink sm:col-span-3" role="alert">{error}</p>{/if}
			<Dialog.Footer class="sm:col-span-3">
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}
					>{busy ? 'Erstellen …' : `${REMINDER_LEVEL_LABELS[level] ?? 'Mahnung'} erstellen`}</Button
				>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
