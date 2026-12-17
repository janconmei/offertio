<script lang="ts">
	import type { Snippet } from 'svelte';
	import * as Card from '$lib/components/ui/card';

	/**
	 * Key figure tile used on the dashboard and in the analytics page: label, one number,
	 * an optional hint line. With `href` the whole tile is a link (the old app linked
	 * every tile). Compact on phones so four tiles fit two by two.
	 */
	let {
		label,
		value,
		hint,
		href,
		preload
	}: {
		label: string;
		value: string;
		hint?: Snippet | string;
		href?: string;
		/** 'tap' where hovering the link would start a heavy read. */
		preload?: 'tap';
	} = $props();
</script>

{#snippet tile()}
	<Card.Root
		class="h-full gap-1 [--card-spacing:--spacing(4)] sm:[--card-spacing:--spacing(5)] {href
			? 'transition-colors group-hover:bg-[color-mix(in_oklch,var(--card),var(--foreground)_4%)]'
			: ''}"
	>
		<Card.Header
			><Card.Description class="text-[13px] sm:text-sm">{label}</Card.Description></Card.Header
		>
		<Card.Content>
			<p class="text-lg font-semibold tabular-nums sm:text-2xl">{value}</p>
			{#if hint}
				<p class="text-xs text-muted-foreground tabular-nums">
					{#if typeof hint === 'string'}{hint}{:else}{@render hint()}{/if}
				</p>
			{/if}
		</Card.Content>
	</Card.Root>
{/snippet}

{#if href}
	<a
		{href}
		data-sveltekit-preload-data={preload}
		class="group block rounded-2xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
		>{@render tile()}</a
	>
{:else}
	{@render tile()}
{/if}
