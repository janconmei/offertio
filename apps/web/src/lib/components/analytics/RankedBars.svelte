<script lang="ts">
	/** A ranked list with proportional bars; `centered` draws the bars as a funnel. */
	interface RankedRow {
		key: string;
		label: string;
		value: number;
		href?: string;
	}

	let {
		rows,
		empty,
		format,
		centered = false
	}: {
		rows: RankedRow[];
		empty: string;
		format: (value: number) => string;
		centered?: boolean;
	} = $props();

	const max = $derived(Math.max(1, ...rows.map((r) => r.value)));
</script>

{#if rows.length === 0}
	<p class="flex h-44 items-center justify-center text-sm text-muted-foreground">{empty}</p>
{:else}
	<ol class="space-y-3 text-sm">
		{#each rows as row (row.key)}
			<li class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1">
				{#if row.href}
					<a
						href={row.href}
						class="block truncate font-medium hover:underline focus-visible:underline"
						>{row.label}</a
					>
				{:else}
					<span class="block truncate font-medium">{row.label}</span>
				{/if}
				<span class="text-right tabular-nums">{format(row.value)}</span>
				<span
					class="col-span-2 flex h-1.5 rounded-full bg-muted {centered ? 'justify-center' : ''}"
					aria-hidden="true"
					><span
						class="block h-1.5 rounded-full bg-chart-1"
						style="width: {Math.round((Math.max(row.value, 0) / max) * 100)}%"
					></span></span
				>
			</li>
		{/each}
	</ol>
{/if}
