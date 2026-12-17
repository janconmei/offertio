<script lang="ts">
	import type { SamplePreviewState } from '$lib/setup/sample-preview';
	import { LoaderCircle } from '@lucide/svelte';

	let { preview }: { preview: SamplePreviewState } = $props();
</script>

<figure class="space-y-2">
	<div class="flex min-h-5 items-center gap-2 text-xs text-muted-foreground" role="status">
		{#if preview.status === 'loading'}
			<LoaderCircle class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
			Vorschau wird aktualisiert …
		{:else if preview.status === 'paused'}
			Vorschau pausiert kurz …
		{:else if preview.status === 'error'}
			Die Vorschau konnte nicht geladen werden.
		{:else if preview.status === 'ready'}
			Musterdokument aus deinen Angaben.
		{/if}
	</div>
	{#if preview.url}
		<iframe
			src={preview.url}
			title="Vorschau eines Musterdokuments"
			class="h-[70vh] w-full rounded-lg border border-border bg-white"
		></iframe>
	{:else}
		<div
			class="flex h-[70vh] items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground"
		>
			Hier erscheint gleich dein Dokument.
		</div>
	{/if}
</figure>
