<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Project, RunningTimerView, Task, Timer } from '$lib/api/types';
	import { chf } from '$lib/format';
	import { formatElapsed, liveValue, timerBillable } from '$lib/time/timer';
	import TaskPicker from '$lib/components/time/TaskPicker.svelte';
	import TimerControls from '$lib/components/time/TimerControls.svelte';
	import TimerTicker from '$lib/components/time/TimerTicker.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Card from '$lib/components/ui/card';
	import { Play } from '@lucide/svelte';

	let {
		running,
		projects,
		tasksByProject,
		lockProject = false,
		lockTaskId = null
	}: {
		running: RunningTimerView;
		projects: Project[];
		tasksByProject: Record<string, Task[]>;
		/** On a project's own page: no project choice in the start form. */
		lockProject?: boolean;
		/** On a task's own page: the timer runs on this task, no choice in the form. */
		lockTaskId?: string | null;
	} = $props();

	let projectId = $state('');
	let taskId = $state('');
	let description = $state('');
	let isBillable = $state(true);
	let busy = $state(false);
	let creatingTask = $state(false);
	let billable = $state(true);
	const rate = $derived(running.project?.hourlyRate ?? 0);

	const selectable = $derived(projects.filter((p) => p.isActive));
	$effect(() => {
		if (!projectId && selectable[0]) projectId = selectable[0].id;
	});

	const openTasks = $derived((tasksByProject[projectId] ?? []).filter((t) => !t.isCompleted));
	const runningDetails = $derived.by(() => {
		if (!running.timer) return '';
		const since = new Date(running.timer.startedAt).toLocaleTimeString('de-CH', {
			hour: '2-digit',
			minute: '2-digit',
			timeZone: 'Europe/Zurich'
		});
		return [`Läuft seit ${since}`, running.task?.name, running.timer.description]
			.filter(Boolean)
			.join(' · ');
	});

	async function start() {
		busy = true;
		try {
			const timer = await api.post<Timer>('/timer/start', {
				projectId,
				taskId: lockTaskId ?? (taskId || null),
				description: description.trim() || null
			});
			timerBillable.set(timer.id, isBillable);
			description = '';
			isBillable = true;
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Timer konnte nicht gestartet werden');
		} finally {
			busy = false;
		}
	}
</script>

{#if running.timer}
	<Card.Root class="sticky top-2 z-10 py-3 md:static md:py-5">
		<Card.Content class="flex items-center gap-3 px-3 md:gap-4 md:px-5">
			<span
				class="size-2.5 shrink-0 animate-pulse rounded-full bg-success motion-reduce:animate-none"
				aria-hidden="true"
			></span>
			<TimerTicker startedAt={running.timer.startedAt}>
				{#snippet children(seconds)}
					<span class="flex shrink-0 flex-col">
						<span
							class="text-2xl font-semibold tracking-tight tabular-nums md:text-4xl"
							role="timer"
							aria-label="Laufzeit">{formatElapsed(seconds)}</span
						>
						{#if billable && rate > 0}
							<span class="text-xs text-muted-foreground tabular-nums" title="Wert bis jetzt"
								>{chf(liveValue(rate, seconds))}</span
							>
						{/if}
					</span>
				{/snippet}
			</TimerTicker>
			<div class="min-w-0 flex-1 text-sm">
				<p class="truncate font-medium">{running.project?.name ?? 'Projekt'}</p>
				<p class="truncate text-muted-foreground">{runningDetails}</p>
			</div>
			<TimerControls {running} labelled bind:billable />
		</Card.Content>
	</Card.Root>
{:else}
	<Card.Root>
		<Card.Content>
			<form
				class="grid grid-cols-2 gap-2 {lockTaskId
					? 'xl:grid-cols-[minmax(0,1fr)_auto]'
					: lockProject
						? 'xl:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]'
						: 'xl:grid-cols-[minmax(0,13rem)_minmax(0,13rem)_minmax(0,1fr)_auto]'}"
				onsubmit={(e) => {
					e.preventDefault();
					void start();
				}}
			>
				{#if !lockProject}
					<NativeSelect
						class={creatingTask ? 'col-span-2 xl:col-span-1' : ''}
						aria-label="Projekt"
						bind:value={projectId}
						onchange={() => {
							taskId = '';
							creatingTask = false;
						}}
					>
						{#each selectable as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
					</NativeSelect>
				{/if}
				{#if !lockTaskId}
					<TaskPicker
						class={lockProject || creatingTask ? 'col-span-2 xl:col-span-1' : ''}
						{projectId}
						tasks={openTasks}
						bind:taskId
						bind:creating={creatingTask}
					/>
				{/if}
				<Input
					class="col-span-2 xl:col-span-1"
					placeholder="Woran arbeitest du?"
					aria-label="Beschreibung"
					bind:value={description}
				/>
				<div class="col-span-2 flex items-center justify-between gap-3 xl:col-span-1">
					<label class="flex items-center gap-2 text-sm"
						><input type="checkbox" bind:checked={isBillable} /> Verrechenbar</label
					>
					<div class="flex items-center gap-3">
						<span
							class="text-lg font-semibold text-muted-foreground tabular-nums"
							aria-hidden="true">0:00:00</span
						>
						<Button type="submit" disabled={busy || !projectId}
							><Play class="size-4" aria-hidden="true" /> Start</Button
						>
					</div>
				</div>
			</form>
		</Card.Content>
	</Card.Root>
{/if}
