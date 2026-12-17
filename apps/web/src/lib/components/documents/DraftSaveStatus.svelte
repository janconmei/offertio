<script lang="ts">
	import type { DraftForm } from '$lib/documents/draft-form.svelte';
	import { Check, CircleAlert, LoaderCircle } from '@lucide/svelte';

	let { form }: { form: DraftForm } = $props();
</script>

<span
	role="status"
	class="inline-flex items-center gap-1.5 text-xs whitespace-nowrap max-sm:w-full {form.saveState ===
		'error' || form.blocked
		? 'text-destructive-ink'
		: form.saveState === 'dirty'
			? 'text-warning-ink'
			: 'text-muted-foreground'}"
>
	{#if form.saveState === 'error' || form.blocked}
		<CircleAlert class="size-3.5" aria-hidden="true" /> Nicht gespeichert
	{:else if form.saveState === 'saving'}
		<LoaderCircle class="size-3.5 animate-spin" aria-hidden="true" /> Speichern …
	{:else if form.saveState === 'dirty'}
		Nicht gespeichert
	{:else}
		<Check class="size-3.5 text-success-ink" aria-hidden="true" /> Gespeichert
	{/if}
</span>
