<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Project } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import { Play } from '@lucide/svelte';

	/** One-tap timer start on the phone; a project picked here runs without task and is billable. */
	let { projects }: { projects: Project[] } = $props();

	let busy = $state(false);

	async function start(project: Project) {
		busy = true;
		try {
			await api.post('/timer/start', { projectId: project.id, taskId: null, description: null });
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Timer konnte nicht gestartet werden');
		} finally {
			await invalidateAll();
			busy = false;
		}
	}
</script>

{#if projects.length > 0}
	<section class="mt-4 md:hidden" aria-label="Schnellstart">
		<h2 class="mb-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
			Schnellstart
		</h2>
		<div class="grid grid-cols-2 gap-2">
			{#each projects as project (project.id)}
				<Button
					variant="outline"
					class="h-auto gap-2 py-3 odd:last:col-span-2"
					disabled={busy}
					aria-label="Timer für {project.name} starten"
					onclick={() => start(project)}
				>
					<span
						class="size-2.5 shrink-0 rounded-full ring-1 ring-foreground/15"
						style="background: {project.color ?? 'var(--muted-foreground)'}"
						aria-hidden="true"
					></span>
					<span class="min-w-0 flex-1 truncate text-left">{project.name}</span>
					<Play class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
				</Button>
			{/each}
		</div>
	</section>
{/if}
