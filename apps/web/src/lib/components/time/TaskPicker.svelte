<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Task } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { cn } from '$lib/utils';
	import { Check, Plus, X } from '@lucide/svelte';

	/** Task choice of the timer, with a new task created in place. */
	let {
		id,
		projectId,
		tasks,
		taskId = $bindable(''),
		creating = $bindable(false),
		class: className = '',
		oncreated
	}: {
		id?: string;
		projectId: string;
		tasks: Task[];
		taskId?: string;
		creating?: boolean;
		class?: string;
		oncreated?: (task: Task) => void;
	} = $props();

	let name = $state('');
	let saving = $state(false);

	function open() {
		name = '';
		creating = true;
	}

	async function create() {
		const trimmed = name.trim();
		if (!trimmed) {
			creating = false;
			return;
		}
		if (saving) return;
		saving = true;
		try {
			const task = await api.post<Task>(`/projects/${projectId}/tasks`, { name: trimmed });
			oncreated?.(task);
			// The select comes back below once its options include the new task.
			await invalidateAll();
			taskId = task.id;
			creating = false;
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Aufgabe konnte nicht angelegt werden');
		} finally {
			saving = false;
		}
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			// Inside the timer's form Enter would start or save the timer.
			event.preventDefault();
			void create();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			event.stopPropagation();
			creating = false;
		}
	}
</script>

<div class={cn('flex min-w-0 items-center gap-1', className)}>
	{#if creating}
		<Input
			{id}
			class="min-w-0 flex-1"
			placeholder="Neue Aufgabe"
			aria-label="Name der neuen Aufgabe"
			autocomplete="off"
			autofocus
			bind:value={name}
			{onkeydown}
		/>
		<Button
			size="icon"
			variant="ghost"
			class="shrink-0"
			disabled={saving}
			aria-label="Aufgabe anlegen"
			onclick={create}><Check class="size-4" aria-hidden="true" /></Button
		>
		<Button
			size="icon"
			variant="ghost"
			class="shrink-0"
			aria-label="Neue Aufgabe abbrechen"
			onclick={() => (creating = false)}><X class="size-4" aria-hidden="true" /></Button
		>
	{:else}
		<NativeSelect {id} class="min-w-0 flex-1" aria-label="Aufgabe" bind:value={taskId}>
			<option value="">Ohne Aufgabe</option>
			{#each tasks as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
		</NativeSelect>
		<Button
			size="icon"
			variant="outline"
			class="shrink-0"
			disabled={!projectId}
			aria-label="Neue Aufgabe anlegen"
			onclick={open}><Plus class="size-4" aria-hidden="true" /></Button
		>
	{/if}
</div>
