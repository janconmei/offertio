<script lang="ts">
	/** Share of a whole as an SVG ring, the values in a legend next to it. */
	let {
		title,
		empty,
		segments,
		format
	}: {
		title: string;
		empty: string;
		segments: { label: string; value: number; color: string }[];
		format: (value: number) => string;
	} = $props();

	// r makes the circumference exactly 100, so percentages are dash lengths.
	const RADIUS = 15.9155;
	const visible = $derived(segments.filter((s) => s.value > 0));
	const total = $derived(visible.reduce((sum, s) => sum + s.value, 0));
	const arcs = $derived.by(() => {
		let offset = 0;
		return visible.map((segment) => {
			const share = (segment.value / total) * 100;
			const arc = { ...segment, share, offset };
			offset += share;
			return arc;
		});
	});
</script>

{#if total === 0}
	<p class="flex h-44 items-center justify-center text-sm text-muted-foreground">{empty}</p>
{:else}
	<div class="flex items-center gap-4">
		<svg
			viewBox="0 0 42 42"
			class="size-28 shrink-0 -rotate-90"
			role="img"
			aria-label="{title}. {visible.map((s) => `${s.label}: ${format(s.value)}`).join(', ')}"
		>
			{#each arcs as arc (arc.label)}
				<circle
					cx="21"
					cy="21"
					r={RADIUS}
					fill="none"
					stroke={arc.color}
					stroke-width="6"
					stroke-dasharray="{arc.share} {100 - arc.share}"
					stroke-dashoffset={-arc.offset}
				/>
			{/each}
		</svg>
		<ul class="min-w-0 flex-1 space-y-1.5 text-sm">
			{#each visible as segment (segment.label)}
				<li class="flex items-center gap-2">
					<span
						class="size-2.5 shrink-0 rounded-sm"
						style="background: {segment.color}"
						aria-hidden="true"
					></span>
					<span class="min-w-0 flex-1 truncate">{segment.label}</span>
					<span class="shrink-0 tabular-nums">{format(segment.value)}</span>
				</li>
			{/each}
		</ul>
	</div>
{/if}
