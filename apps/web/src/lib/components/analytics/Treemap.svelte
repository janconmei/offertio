<script lang="ts">
	import {
		segmentColor,
		squarify,
		topWithRest,
		TREEMAP_WIDTH,
		type ValueRow
	} from '$lib/analytics/charts';

	/** Share of each item as area. Small tiles keep their name in the tooltip only. */
	let {
		title,
		empty,
		rows,
		format
	}: {
		title: string;
		empty: string;
		rows: ValueRow[];
		format: (value: number) => string;
	} = $props();

	const MAX_TILES = 12;
	const tiles = $derived(squarify(topWithRest(rows, MAX_TILES)));
	const pct = (value: number, of: number) => `${(value / of) * 100}%`;
	const roomForText = (tile: { w: number; h: number }) => tile.w >= 32 && tile.h >= 24;
</script>

{#if tiles.length === 0}
	<p class="flex h-44 items-center justify-center text-sm text-muted-foreground">{empty}</p>
{:else}
	<div
		class="relative h-56 w-full overflow-hidden rounded-xl"
		role="img"
		aria-label="{title}. {tiles.map((t) => `${t.name}: ${format(t.value)}`).join(', ')}"
	>
		{#each tiles as tile, i (i)}
			<div
				class="absolute overflow-hidden border-2 border-card p-1.5 text-[11px] leading-tight"
				style="left: {pct(tile.x, TREEMAP_WIDTH)}; top: {pct(tile.y, 100)}; width: {pct(
					tile.w,
					TREEMAP_WIDTH
				)}; height: {pct(tile.h, 100)}; background: color-mix(in oklch, {segmentColor(
					i
				)} 30%, var(--card));"
				title="{tile.name}: {format(tile.value)}"
			>
				{#if roomForText(tile)}
					<span class="block truncate font-medium">{tile.name}</span>
					<span class="block truncate tabular-nums">{format(tile.value)}</span>
				{/if}
			</div>
		{/each}
	</div>
{/if}
