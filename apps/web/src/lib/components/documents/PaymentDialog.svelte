<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { chf, parseChf, rappenToInput, todayZurich, PAYMENT_METHOD_LABELS } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		documentId,
		outstanding,
		onsaved
	}: {
		open?: boolean;
		documentId: string;
		outstanding: number;
		onsaved: () => void | Promise<void>;
	} = $props();

	let amount = $state('');
	let paidOn = $state(todayZurich());
	let method = $state('bank');
	let reference = $state('');
	let note = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			amount = rappenToInput(Math.max(outstanding, 0));
			paidOn = todayZurich();
			method = 'bank';
			reference = note = '';
			error = null;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const rappen = parseChf(amount);
		if (rappen === null || rappen <= 0) {
			error = 'Bitte einen Betrag grösser als 0 eingeben.';
			return;
		}
		busy = true;
		error = null;
		try {
			await api.post(`/documents/${documentId}/payments`, {
				amount: rappen,
				paidOn,
				method,
				...(reference.trim() ? { reference: reference.trim() } : {}),
				...(note.trim() ? { note: note.trim() } : {})
			});
			toast.success(
				rappen >= outstanding ? 'Zahlung erfasst. Vollständig bezahlt.' : 'Zahlung erfasst'
			);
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
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Zahlung erfassen</Dialog.Title>
			<Dialog.Description
				>Offen sind {chf(outstanding)}. Teilzahlungen sind möglich; der Status der Rechnung folgt
				den Zahlungen.</Dialog.Description
			>
		</Dialog.Header>
		<form class="grid gap-4 sm:grid-cols-2" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="payAmount">Betrag (CHF)</Label><Input
					id="payAmount"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={amount}
					onfocus={(e) => e.currentTarget.select()}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="payDate">Zahlungsdatum</Label><Input
					id="payDate"
					type="date"
					bind:value={paidOn}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="payMethod">Zahlungsart</Label>
				<NativeSelect id="payMethod" bind:value={method}>
					{#each Object.entries(PAYMENT_METHOD_LABELS) as [value, label] (value)}<option {value}
							>{label}</option
						>{/each}
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="payRef">Referenz</Label><Input
					id="payRef"
					bind:value={reference}
					maxlength={200}
				/>
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="payNote">Notiz</Label><Input id="payNote" bind:value={note} maxlength={2000} />
			</div>
			{#if error}<p class="text-sm text-destructive-ink sm:col-span-2" role="alert">{error}</p>{/if}
			<Dialog.Footer class="sm:col-span-2">
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Zahlung speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
