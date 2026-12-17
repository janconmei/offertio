<script lang="ts">
	import type { AutosaveState } from '$lib/setup/autosave';
	import { Check, CircleAlert, LoaderCircle } from '@lucide/svelte';

	let { state }: { state: AutosaveState } = $props();
</script>

<span
	role="status"
	class="inline-flex min-h-5 items-center gap-1.5 text-xs whitespace-nowrap {state === 'error'
		? 'text-destructive-ink'
		: 'text-muted-foreground'}"
>
	{#if state === 'error'}
		<CircleAlert class="size-3.5" aria-hidden="true" /> Nicht gespeichert
	{:else if state === 'saving'}
		<LoaderCircle class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
		Speichern …
	{:else if state === 'dirty'}
		Speichern …
	{:else if state === 'saved'}
		<Check class="size-3.5 text-success-ink" aria-hidden="true" /> Gespeichert
	{/if}
</span>
