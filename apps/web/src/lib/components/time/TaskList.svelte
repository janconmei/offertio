<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import type { Project, Task } from '$lib/api/types';
	import { hours } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import ImportRow from '$lib/components/data/ImportRow.svelte';
	import { Check, Pencil, Trash2, Upload, X } from '@lucide/svelte';

	let {
		project,
		tasks,
		minutesByTask
	}: {
		project: Project;
		tasks: Task[];
		minutesByTask: Record<string, number>;
	} = $props();

	let newName = $state('');
	let adding = $state(false);
	let editingId = $state<string | null>(null);
	let editingName = $state('');
	let savingName = $state(false);
	let importOpen = $state(false);
	let importRunning = $state(false);

	const doneTasks = $derived(tasks.filter((t) => t.isCompleted).length);

	async function call(action: () => Promise<unknown>, success?: string): Promise<boolean> {
		try {
			await action();
			if (success) toast.success(success);
			await invalidateAll();
			return true;
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Aktion fehlgeschlagen');
			return false;
		}
	}

	async function add(event: SubmitEvent) {
		event.preventDefault();
		const name = newName.trim();
		if (!name || adding) return;
		adding = true;
		const saved = await call(() => api.post(`/projects/${project.id}/tasks`, { name }));
		adding = false;
		if (saved) newName = '';
	}

	function startRename(task: Task) {
		editingId = task.id;
		editingName = task.name;
	}

	async function saveRename(event: SubmitEvent, task: Task) {
		event.preventDefault();
		const name = editingName.trim();
		if (!name || savingName) return;
		if (name === task.name) {
			editingId = null;
			return;
		}
		savingName = true;
		const saved = await call(() => api.patch(`/tasks/${task.id}`, { name }));
		savingName = false;
		if (saved) editingId = null;
	}

	async function remove(task: Task) {
		const ok = await confirmDialog({
			title: `Aufgabe «${task.name}» in den Papierkorb verschieben?`,
			description:
				'Erfasste Zeiten werden mitverschoben und lassen sich gemeinsam wiederherstellen.',
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		await call(() => api.delete(`/tasks/${task.id}`), 'Aufgabe in den Papierkorb verschoben');
	}
</script>

{#if tasks.length > 0}
	<div class="mt-4 mb-1 flex items-center justify-between first:mt-0">
		<h3 class="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">Aufgaben</h3>
		<span class="text-xs text-muted-foreground tabular-nums"
			>{doneTasks}/{tasks.length} erledigt</span
		>
	</div>
	<ul class="space-y-1 text-sm">
		{#each tasks as task (task.id)}
			{@const taskMinutes = minutesByTask[task.id]}
			<li class="flex items-center gap-2">
				<Checkbox
					checked={task.isCompleted}
					disabled={!project.isActive}
					aria-label="{task.name} erledigt"
					onCheckedChange={(value) =>
						call(() => api.patch(`/tasks/${task.id}`, { isCompleted: value }))}
				/>
				{#if editingId === task.id}
					<form
						class="flex min-w-0 flex-1 items-center gap-1"
						onsubmit={(e) => saveRename(e, task)}
					>
						<Input
							class="h-8"
							aria-label="Neuer Name für {task.name}"
							autocomplete="off"
							bind:value={editingName}
							onkeydown={(e) => {
								if (e.key === 'Escape') editingId = null;
							}}
						/>
						<Button
							type="submit"
							size="icon-xs"
							variant="ghost"
							disabled={savingName}
							aria-label="Name speichern"><Check aria-hidden="true" /></Button
						>
						<Button
							size="icon-xs"
							variant="ghost"
							aria-label="Umbenennen abbrechen"
							onclick={() => (editingId = null)}><X aria-hidden="true" /></Button
						>
					</form>
				{:else}
					<a
						href="/zeit/projekte/{project.id}/aufgaben/{task.id}"
						class="min-w-0 flex-1 wrap-anywhere hover:underline focus-visible:underline {task.isCompleted
							? 'text-muted-foreground line-through'
							: ''}">{task.name}</a
					>
					{#if taskMinutes}<span class="shrink-0 text-xs text-muted-foreground tabular-nums"
							>{hours(taskMinutes)}</span
						>{/if}
					{#if project.isActive}
						<Button
							size="icon-xs"
							variant="ghost"
							class="text-muted-foreground"
							aria-label="Aufgabe {task.name} umbenennen"
							onclick={() => startRename(task)}><Pencil aria-hidden="true" /></Button
						>
						<Button
							size="icon-xs"
							variant="ghost"
							class="text-muted-foreground hover:text-destructive"
							aria-label="Aufgabe {task.name} löschen"
							onclick={() => remove(task)}><Trash2 aria-hidden="true" /></Button
						>
					{/if}
				{/if}
			</li>
		{/each}
	</ul>
{/if}
{#if project.isActive}
	<form class="mt-auto flex gap-2 pt-3" onsubmit={add}>
		<Input
			placeholder="Neue Aufgabe"
			aria-label="Neue Aufgabe für {project.name}"
			autocomplete="off"
			bind:value={newName}
		/>
		<Button type="submit" variant="outline" disabled={adding}>Hinzufügen</Button>
	</form>
	<div class="mt-2 flex justify-end">
		<Button
			variant="ghost"
			size="sm"
			disabled={importRunning}
			aria-expanded={importOpen}
			onclick={() => (importOpen = !importOpen)}
			><Upload aria-hidden="true" /> Aufgaben importieren</Button
		>
	</div>
	{#if importOpen}
		<ul class="mt-2">
			<ImportRow
				kind="time"
				projectId={project.id}
				title="Aufgaben mit Zeiten"
				hint="Spalten Group, Task, Start Date, End Date, Duration, Notes. Alles landet in diesem Projekt, fehlende Aufgaben werden angelegt."
				locked={false}
				onrunning={(running) => (importRunning = running)}
			/>
		</ul>
	{/if}
{/if}
