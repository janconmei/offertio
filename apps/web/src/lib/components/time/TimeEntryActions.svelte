<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import type { TimeEntry, Timer } from '$lib/api/types';
	import { date, hours } from '$lib/format';
	import { timerBillable } from '$lib/time/timer';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Pencil, Play, Trash2 } from '@lucide/svelte';

	let {
		entry,
		projectName,
		canContinue,
		onedit
	}: {
		entry: TimeEntry;
		projectName: string;
		/** False for inactive projects: no new time on them, as in the old app. */
		canContinue: boolean;
		onedit: (entry: TimeEntry) => void;
	} = $props();

	const label = $derived(`${projectName} vom ${date(entry.date)}`);
	let busy = $state(false);

	async function continueEntry() {
		busy = true;
		try {
			const timer = await api.post<Timer>(`/time-entries/${entry.id}/continue`, {});
			timerBillable.set(timer.id, entry.isBillable);
			toast.success('Timer läuft');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Timer konnte nicht gestartet werden');
		} finally {
			busy = false;
		}
	}

	async function remove() {
		const ok = await confirmDialog({
			title: 'Zeiteintrag in den Papierkorb verschieben?',
			description: `${projectName}, ${date(entry.date)} · ${hours(entry.durationMinutes)}`,
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		try {
			await api.delete(`/time-entries/${entry.id}`);
			toast.success('Eintrag verschoben');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Löschen fehlgeschlagen');
		}
	}
</script>

<div class="flex items-center justify-end gap-0.5">
	{#if canContinue}
		<Button
			size="xs"
			variant="ghost"
			class="size-8 px-0 lg:size-6"
			aria-label="Eintrag {label} fortsetzen"
			title="Fortsetzen"
			onclick={continueEntry}
			disabled={busy}
		>
			<Play class="size-4 lg:size-3.5" aria-hidden="true" />
		</Button>
	{/if}
	{#if entry.documentLineId}
		<Badge variant="secondary" class="hidden lg:inline-flex">verrechnet</Badge>
	{:else}
		<Button
			size="xs"
			variant="ghost"
			class="size-8 px-0 lg:h-6 lg:w-auto lg:px-2.5"
			aria-label="Eintrag {label} bearbeiten"
			onclick={() => onedit(entry)}
		>
			<Pencil class="size-4 lg:hidden" aria-hidden="true" />
			<span class="hidden lg:inline">Bearbeiten</span>
		</Button>
		<Button
			size="xs"
			variant="ghost"
			class="size-8 px-0 text-destructive hover:text-destructive lg:h-6 lg:w-auto lg:px-2.5"
			aria-label="Eintrag {label} löschen"
			onclick={remove}
		>
			<Trash2 class="size-4 lg:hidden" aria-hidden="true" />
			<span class="hidden lg:inline">Löschen</span>
		</Button>
	{/if}
</div>
