<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { RunningTimerView, Task } from '$lib/api/types';
	import { chf } from '$lib/format';
	import { liveValue, timerBillable } from '$lib/time/timer';
	import TaskPicker from '$lib/components/time/TaskPicker.svelte';
	import TimerTicker from '$lib/components/time/TimerTicker.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		running,
		onsaved
	}: {
		open?: boolean;
		running: RunningTimerView;
		onsaved: (billable: boolean) => void;
	} = $props();

	let taskId = $state('');
	let description = $state('');
	let isBillable = $state(true);
	let tasks = $state<Task[]>([]);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const options = $derived(tasks.filter((t) => !t.isCompleted || t.id === taskId));

	// Seeds the form when the dialog opens; the task list is read only then, not with the layout.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			const timer = running.timer;
			if (!timer) return;
			taskId = timer.taskId ?? '';
			description = timer.description ?? '';
			isBillable = timerBillable.isBillable(timer.id);
			tasks = running.task ? [running.task] : [];
			error = null;
			api
				.get<Task[]>(`/projects/${timer.projectId}/tasks`)
				.then((loaded) => (tasks = loaded))
				.catch(() => (error = 'Aufgaben konnten nicht geladen werden.'));
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const timer = running.timer;
		if (!timer) return;
		busy = true;
		error = null;
		try {
			await api.patch('/timer', {
				taskId: taskId || null,
				description: description.trim() || null
			});
			timerBillable.set(timer.id, isBillable);
			onsaved(isBillable);
			toast.success('Timer gespeichert');
			open = false;
			await invalidateAll();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header><Dialog.Title>Timer bearbeiten</Dialog.Title></Dialog.Header>
		<form class="grid gap-4" onsubmit={submit} oninput={() => (error = null)}>
			<div class="space-y-1.5">
				<Label for="timerTask">Aufgabe</Label>
				<TaskPicker
					id="timerTask"
					projectId={running.timer?.projectId ?? ''}
					tasks={options}
					bind:taskId
					oncreated={(task) => (tasks = [...tasks, task])}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="timerDesc">Beschreibung</Label>
				<Input id="timerDesc" placeholder="Woran arbeitest du?" bind:value={description} />
			</div>
			<div class="flex items-center justify-between gap-3 text-sm">
				<label class="flex items-center gap-2"
					><input type="checkbox" bind:checked={isBillable} /> Verrechenbar</label
				>
				{#if isBillable && running.timer && running.project}
					{@const rate = running.project.hourlyRate}
					<TimerTicker startedAt={running.timer.startedAt}>
						{#snippet children(seconds)}
							<span class="text-muted-foreground tabular-nums">{chf(liveValue(rate, seconds))}</span
							>
						{/snippet}
					</TimerTicker>
				{/if}
			</div>
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
