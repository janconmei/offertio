<script lang="ts">
	/** Two series side by side per slot (fakturiert gegen bezahlt). Tap a slot to read it. */
	let {
		title,
		empty,
		labels,
		first,
		second,
		format
	}: {
		title: string;
		empty: string;
		labels: string[];
		first: { name: string; values: number[] };
		second: { name: string; values: number[] };
		format: (value: number) => string;
	} = $props();

	let active = $state<number | null>(null);
	const max = $derived(Math.max(1, ...[...first.values, ...second.values].map(Math.abs)));
	const isEmpty = $derived([...first.values, ...second.values].every((v) => v === 0));
	const labelStep = $derived(Math.ceil(labels.length / 12));
	const height = (value: number) => `${Math.round((Math.max(value, 0) / max) * 100)}%`;
</script>

{#if isEmpty}
	<p class="flex h-44 items-center justify-center text-sm text-muted-foreground">{empty}</p>
{:else}
	<div
		class="flex h-40 items-end gap-1 border-b border-border"
		role="img"
		aria-label="{title}. {labels
			.map(
				(l, i) =>
					`${l}: ${first.name} ${format(first.values[i] ?? 0)}, ${second.name} ${format(second.values[i] ?? 0)}`
			)
			.join('; ')}"
	>
		{#each labels as _, i (i)}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class="group relative flex h-full flex-1 items-end justify-center gap-px"
				onclick={() => (active = active === i ? null : i)}
			>
				<div
					class="flex-1 rounded-t bg-chart-2"
					style="height: {height(first.values[i] ?? 0)}"
				></div>
				<div
					class="flex-1 rounded-t bg-chart-3"
					style="height: {height(second.values[i] ?? 0)}"
				></div>
				<span
					class="pointer-events-none absolute bottom-full z-10 mb-1 rounded bg-inverse px-1.5 py-0.5 text-[10px] whitespace-nowrap text-inverse-foreground tabular-nums {i <
					2
						? 'left-0'
						: i > labels.length - 3
							? 'right-0'
							: 'left-1/2 -translate-x-1/2'} {active === i ? 'block' : 'hidden group-hover:block'}"
					>{format(first.values[i] ?? 0)} / {format(second.values[i] ?? 0)}</span
				>
			</div>
		{/each}
	</div>
	<div class="mt-1 flex gap-1 text-[10px] text-muted-foreground" aria-hidden="true">
		{#each labels as label, i (i)}<span class="min-w-0 flex-1 text-center whitespace-nowrap"
				>{i % labelStep === 0 ? label : ''}</span
			>{/each}
	</div>
	<div class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
		<span class="flex items-center gap-1.5"
			><span class="size-2.5 rounded-sm bg-chart-2" aria-hidden="true"></span>{first.name}</span
		>
		<span class="flex items-center gap-1.5"
			><span class="size-2.5 rounded-sm bg-chart-3" aria-hidden="true"></span>{second.name}</span
		>
	</div>
{/if}
