<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import type { RunningTimerView } from '$lib/api/types';
	import { timerBillable } from '$lib/time/timer';
	import TimerEditDialog from '$lib/components/time/TimerEditDialog.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Pencil, Square, X } from '@lucide/svelte';

	/** Edit, stop and discard for the running timer; `labelled` shows words from md upwards. */
	let {
		running,
		labelled = false,
		billable = $bindable(true)
	}: {
		running: RunningTimerView;
		labelled?: boolean;
		/** Starts true and reads the browser's choice after hydration, so server and client agree. */
		billable?: boolean;
	} = $props();

	let busy = $state(false);
	let editOpen = $state(false);
	const timerId = $derived(running.timer?.id);
	$effect(() => {
		if (timerId) billable = timerBillable.isBillable(timerId);
	});

	const buttonSize = $derived(labelled ? ('default' as const) : ('icon-sm' as const));
	const buttonClass = $derived(labelled ? 'w-9 px-0 md:w-auto md:px-4' : '');

	async function stop() {
		if (!timerId) return;
		busy = true;
		try {
			await api.post('/timer/stop', { isBillable: timerBillable.isBillable(timerId) });
			toast.success('Zeit erfasst');
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Timer konnte nicht gestoppt werden');
		} finally {
			// Also after a failure: the timer may have been stopped on another device.
			await invalidateAll();
			busy = false;
		}
	}

	async function discard() {
		const ok = await confirmDialog({
			title: 'Laufenden Timer verwerfen?',
			description: 'Die Zeit wird nicht gespeichert.',
			confirmLabel: 'Verwerfen',
			destructive: true
		});
		if (!ok) return;
		busy = true;
		try {
			await api.delete('/timer');
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Verwerfen fehlgeschlagen');
		} finally {
			await invalidateAll();
			busy = false;
		}
	}
</script>

<div class="flex shrink-0 items-center gap-1 md:gap-2">
	{#if !billable}
		<Badge variant="outline" class="hidden lg:inline-flex">nicht verrechenbar</Badge>
	{/if}
	<Button
		variant="ghost"
		size={buttonSize}
		class={buttonClass}
		aria-label="Timer bearbeiten"
		onclick={() => (editOpen = true)}
		disabled={busy}
	>
		<Pencil class="size-4 {labelled ? 'md:hidden' : ''}" aria-hidden="true" />
		{#if labelled}<span class="hidden md:inline">Bearbeiten</span>{/if}
	</Button>
	<Button size={buttonSize} class={buttonClass} aria-label="Stoppen" onclick={stop} disabled={busy}>
		<Square class="size-4" aria-hidden="true" />
		{#if labelled}<span class="hidden md:inline">Stoppen</span>{/if}
	</Button>
	<Button
		variant="ghost"
		size={buttonSize}
		class={buttonClass}
		aria-label="Verwerfen"
		onclick={discard}
		disabled={busy}
	>
		<X class="size-4 {labelled ? 'md:hidden' : ''}" aria-hidden="true" />
		{#if labelled}<span class="hidden md:inline">Verwerfen</span>{/if}
	</Button>
</div>

<TimerEditDialog bind:open={editOpen} {running} onsaved={(value) => (billable = value)} />
