<script lang="ts">
	/** Plain CSS bars without a chart library, labelled for screen readers. Tap a bar to read it. */
	let {
		title,
		empty,
		labels,
		values,
		format,
		detail
	}: {
		title: string;
		empty: string;
		labels: string[];
		values: number[];
		format: (value: number) => string;
		/** Extra text after the value, for example a count. */
		detail?: (index: number) => string;
	} = $props();

	const tip = (value: number, i: number) =>
		detail ? `${format(value)} · ${detail(i)}` : format(value);

	let active = $state<number | null>(null);
	const max = $derived(Math.max(1, ...values.map((v) => Math.abs(v))));
	const isEmpty = $derived(values.every((v) => v === 0));
	// Labels stay readable on a phone: at most twelve along the axis.
	const labelStep = $derived(Math.ceil(labels.length / 12));
</script>

{#if isEmpty}
	<p class="flex h-44 items-center justify-center text-sm text-muted-foreground">{empty}</p>
{:else}
	<div
		class="flex h-40 items-end gap-1 border-b border-border"
		role="img"
		aria-label="{title}. {labels.map((l, i) => `${l}: ${tip(values[i] ?? 0, i)}`).join(', ')}"
	>
		{#each values as value, i (i)}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div
				class="group relative flex h-full flex-1 flex-col justify-end"
				onclick={() => (active = active === i ? null : i)}
			>
				<div
					class="relative rounded-t transition-colors {value < 0
						? 'bg-destructive/70'
						: 'bg-chart-1 group-hover:bg-chart-1/80'} {value !== 0 ? 'min-h-0.5' : ''}"
					style="height: {Math.round((Math.abs(value) / max) * 100)}%"
				>
					<span
						class="pointer-events-none absolute bottom-full z-10 mb-1 rounded bg-inverse px-1.5 py-0.5 text-[10px] whitespace-nowrap text-inverse-foreground tabular-nums {i <
						2
							? 'left-0'
							: i > values.length - 3
								? 'right-0'
								: 'left-1/2 -translate-x-1/2'} {active === i
							? 'block'
							: 'hidden group-hover:block'}">{tip(value, i)}</span
					>
				</div>
			</div>
		{/each}
	</div>
	<div class="mt-1 flex gap-1 text-[10px] text-muted-foreground" aria-hidden="true">
		{#each labels as label, i (i)}<span class="min-w-0 flex-1 text-center whitespace-nowrap"
				>{i % labelStep === 0 ? label : ''}</span
			>{/each}
	</div>
{/if}
