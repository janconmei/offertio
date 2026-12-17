<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Project, Task, TimeEntry } from '$lib/api/types';
	import { hours, minutesToInput, parseDurationToMinutes, todayZurich } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		entry = null,
		projects,
		tasksByProject,
		defaultDate,
		defaultTaskId = ''
	}: {
		open?: boolean;
		entry?: TimeEntry | null;
		projects: Project[];
		tasksByProject: Record<string, Task[]>;
		/** Date for a new entry: the month being viewed, not always today. */
		defaultDate?: string;
		/** Task for a new entry, on a task's own page. */
		defaultTaskId?: string;
	} = $props();

	let projectId = $state('');
	let taskId = $state('');
	let day = $state(todayZurich());
	let mode = $state<'duration' | 'range'>('duration');
	let duration = $state('1:00');
	let startTime = $state('');
	let endTime = $state('');
	let description = $state('');
	let isBillable = $state(true);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const openTasks = $derived(
		(tasksByProject[projectId] ?? []).filter((t) => !t.isCompleted || t.id === taskId)
	);

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			projectId = entry?.projectId ?? projects[0]?.id ?? '';
			taskId = entry?.taskId ?? defaultTaskId;
			day = entry?.date ?? defaultDate ?? todayZurich();
			mode = entry?.startTime && entry.endTime ? 'range' : 'duration';
			duration = minutesToInput(entry?.durationMinutes ?? 60);
			startTime = entry?.startTime ?? '';
			endTime = entry?.endTime ?? '';
			description = entry?.description ?? '';
			isBillable = entry?.isBillable ?? true;
			error = null;
		});
	});

	const toMinutes = (time: string) => {
		const [h = 0, m = 0] = time.split(':').map(Number);
		return h * 60 + m;
	};
	const rangeMinutes = $derived(
		startTime && endTime && endTime > startTime ? toMinutes(endTime) - toMinutes(startTime) : null
	);
	const rangeInvalid = $derived(startTime !== '' && endTime !== '' && endTime <= startTime);

	function normalizeDuration() {
		const minutes = parseDurationToMinutes(duration);
		if (minutes) duration = minutesToInput(minutes);
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const timing =
			mode === 'range'
				? { startTime, endTime }
				: { durationMinutes: parseDurationToMinutes(duration), startTime: null, endTime: null };
		if (mode === 'duration' && !timing.durationMinutes) {
			error = 'Bitte eine Dauer eingeben, z. B. 1:30.';
			return;
		}
		if (mode === 'duration' && (timing.durationMinutes ?? 0) > 1440) {
			error = 'Höchstens 24:00 pro Eintrag.';
			return;
		}
		if (mode === 'range' && (!startTime || !endTime)) {
			error = 'Bitte Von und Bis eingeben.';
			return;
		}
		if (mode === 'range' && rangeInvalid) {
			error = 'Bis muss nach Von liegen.';
			return;
		}
		busy = true;
		error = null;
		const body = {
			taskId: taskId || null,
			date: day,
			...timing,
			description: description.trim() || null,
			isBillable
		};
		try {
			if (entry) await api.patch(`/time-entries/${entry.id}`, body);
			else await api.post('/time-entries', { projectId, ...body });
			toast.success(entry ? 'Eintrag gespeichert' : 'Zeit erfasst');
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
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header
			><Dialog.Title>{entry ? 'Eintrag bearbeiten' : 'Zeit erfassen'}</Dialog.Title></Dialog.Header
		>
		<form class="grid gap-4 sm:grid-cols-2" onsubmit={submit} oninput={() => (error = null)}>
			<div class="space-y-1.5">
				<Label for="teProject">Projekt</Label>
				<NativeSelect
					id="teProject"
					bind:value={projectId}
					disabled={entry !== null}
					onchange={() => (taskId = '')}
				>
					{#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="teTask">Aufgabe</Label>
				<NativeSelect id="teTask" bind:value={taskId}>
					<option value="">Ohne Aufgabe</option>
					{#each openTasks as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="teDate">Datum</Label><Input id="teDate" type="date" bind:value={day} required />
			</div>
			<fieldset>
				<legend class="mb-2 text-sm font-medium">Erfassung</legend>
				<div class="inline-flex rounded-full bg-muted p-0.5">
					{#each [['duration', 'Dauer'], ['range', 'Von/Bis']] as const as [value, label] (value)}
						<Button
							size="xs"
							variant="ghost"
							class={mode === value ? 'bg-card shadow-xs hover:bg-card' : 'text-muted-foreground'}
							aria-pressed={mode === value}
							onclick={() => {
								mode = value;
								error = null;
							}}>{label}</Button
						>
					{/each}
				</div>
			</fieldset>
			{#if mode === 'duration'}
				<div class="space-y-1.5 sm:col-span-2">
					<Label for="teDuration">Dauer (h:mm)</Label><Input
						id="teDuration"
						class="text-right tabular-nums"
						autocomplete="off"
						aria-describedby="teDurationHint"
						bind:value={duration}
						onblur={normalizeDuration}
						placeholder="1:30"
						required
					/>
					<p id="teDurationHint" class="text-xs text-muted-foreground">z. B. 1:30, 1.5 oder 90m</p>
				</div>
			{:else}
				<div class="space-y-1.5">
					<Label for="teStart">Von</Label><Input
						id="teStart"
						type="time"
						bind:value={startTime}
						required
					/>
				</div>
				<div class="space-y-1.5">
					<Label for="teEnd">Bis</Label><Input
						id="teEnd"
						type="time"
						aria-invalid={rangeInvalid ? true : undefined}
						bind:value={endTime}
						required
					/>
				</div>
				{#if rangeMinutes !== null}
					<p class="text-sm text-muted-foreground tabular-nums sm:col-span-2">
						Dauer: {hours(rangeMinutes)}
					</p>
				{/if}
			{/if}
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="teDesc">Beschreibung</Label><Input id="teDesc" bind:value={description} />
			</div>
			<label class="flex items-center gap-2 text-sm sm:col-span-2"
				><input type="checkbox" bind:checked={isBillable} /> Verrechenbar</label
			>
			{#if error}<p class="text-sm text-destructive-ink sm:col-span-2" role="alert">{error}</p>{/if}
			<Dialog.Footer class="sm:col-span-2">
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
