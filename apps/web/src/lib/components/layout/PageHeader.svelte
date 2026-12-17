<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		title,
		description,
		meta,
		actions
	}: { title: string; description?: string; meta?: Snippet; actions?: Snippet } = $props();
</script>

<header class="mb-8 flex flex-wrap items-end justify-between gap-4">
	<div>
		<h1 class="text-2xl font-semibold tracking-tight md:text-[28px]">{title}</h1>
		{#if description}
			<p class="mt-1 text-[15px] text-muted-foreground">{description}</p>
		{/if}
		{#if meta}
			<div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
				{@render meta()}
			</div>
		{/if}
	</div>
	{#if actions}
		<div class="flex flex-wrap items-center gap-2 max-sm:w-full">{@render actions()}</div>
	{/if}
</header>
