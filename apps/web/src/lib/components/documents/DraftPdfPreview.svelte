<script lang="ts">
	import { onMount } from 'svelte';
	import { ApiError, type ApiErrorBody } from '$lib/api/client';
	import { Button } from '$lib/components/ui/button';
	import { LoaderCircle } from '@lucide/svelte';

	let { url, onopen }: { url: string; onopen: () => void } = $props();

	// Phones show a PDF in a frame unreliably; there the button alone opens it.
	let inline = $state(false);
	onMount(() => {
		inline = matchMedia('(min-width: 640px)').matches;
	});

	let objectUrl = $state<string | null>(null);
	let problem = $state<string | null>(null);

	// Fetched rather than framed directly, so a failure reads as a message and not as raw JSON.
	$effect(() => {
		if (!inline) return;
		const controller = new AbortController();
		let created: string | null = null;
		void (async () => {
			try {
				const response = await fetch(url, { signal: controller.signal });
				if (!response.ok) {
					const body = (await response.json().catch(() => null)) as ApiErrorBody | null;
					problem = body
						? new ApiError(response.status, body).userMessage
						: 'Die Vorschau konnte nicht geladen werden.';
					return;
				}
				const blob = await response.blob();
				if (controller.signal.aborted) return;
				created = URL.createObjectURL(blob);
				objectUrl = created;
			} catch {
				if (!controller.signal.aborted) problem = 'Die Vorschau konnte nicht geladen werden.';
			}
		})();
		return () => {
			controller.abort();
			if (created) URL.revokeObjectURL(created);
		};
	});
</script>

{#if inline}
	{#if objectUrl}
		<iframe
			src={objectUrl}
			title="PDF-Vorschau des Entwurfs"
			class="h-[70vh] w-full rounded-lg border border-border bg-white"
		></iframe>
	{:else if problem}
		<p role="alert" class="text-sm text-destructive-ink">{problem}</p>
	{:else}
		<p role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
			<LoaderCircle class="size-4 animate-spin" aria-hidden="true" /> Vorschau wird erstellt …
		</p>
	{/if}
	<div class="mt-3">
		<Button variant="ghost" size="sm" onclick={onopen}>In neuem Tab öffnen</Button>
	</div>
{:else}
	<p class="mb-3 text-sm text-muted-foreground">
		Das PDF zeigt den Entwurf, wie er gedruckt aussieht.
	</p>
	<Button variant="outline" onclick={onopen}>PDF öffnen</Button>
{/if}
