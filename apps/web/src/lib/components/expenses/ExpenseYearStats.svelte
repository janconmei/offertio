<script lang="ts">
	import type { ExpenseOverview } from '$lib/api/types';
	import { chf } from '$lib/format';
	import { expensesHref } from '$lib/expenses/page-state';
	import BarChart from '$lib/components/analytics/BarChart.svelte';
	import { Button } from '$lib/components/ui/button';
	import { ChevronLeft, ChevronRight } from '@lucide/svelte';

	let {
		overview,
		monat,
		currentYear
	}: { overview: ExpenseOverview; monat: string | null; currentYear: number } = $props();

	const MONTHS = [
		'Jan',
		'Feb',
		'Mär',
		'Apr',
		'Mai',
		'Jun',
		'Jul',
		'Aug',
		'Sep',
		'Okt',
		'Nov',
		'Dez'
	];
	const FILTERS = [
		{ value: 'all', label: 'Alle' },
		{ value: 'recurring', label: 'Wiederkehrend' },
		{ value: 'oneTime', label: 'Einmalig' }
	] as const;

	let filter = $state<'all' | 'recurring' | 'oneTime'>('all');
	const buckets = $derived(overview.months.map((m) => m[filter]));
	const yearTotal = $derived(buckets.reduce((sum, b) => sum + b.total, 0));
	const canGoForward = $derived(overview.year < currentYear);
	const countText = (n: number) => (n === 1 ? '1 Ausgabe' : `${n} Ausgaben`);
</script>

<div class="surface-card rounded-2xl border border-border/80 bg-card p-4">
	<div class="mb-3 flex flex-wrap items-center justify-between gap-2">
		<div class="flex items-center gap-1">
			<Button
				size="icon-sm"
				variant="ghost"
				href={expensesHref({ monat, jahr: overview.year - 1 })}
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
				aria-label="Vorheriges Jahr"><ChevronLeft class="size-4" aria-hidden="true" /></Button
			>
			<span class="min-w-12 text-center font-semibold tabular-nums">{overview.year}</span>
			{#if canGoForward}
				<Button
					size="icon-sm"
					variant="ghost"
					href={expensesHref({ monat, jahr: overview.year + 1 })}
					data-sveltekit-noscroll
					data-sveltekit-keepfocus
					aria-label="Nächstes Jahr"><ChevronRight class="size-4" aria-hidden="true" /></Button
				>
			{:else}
				<Button size="icon-sm" variant="ghost" disabled aria-label="Nächstes Jahr"
					><ChevronRight class="size-4" aria-hidden="true" /></Button
				>
			{/if}
		</div>
		<div class="flex gap-1" role="group" aria-label="Statistik filtern">
			{#each FILTERS as option (option.value)}
				<Button
					size="xs"
					class={filter === option.value ? '' : 'text-muted-foreground'}
					variant={filter === option.value ? 'secondary' : 'ghost'}
					aria-pressed={filter === option.value}
					onclick={() => (filter = option.value)}>{option.label}</Button
				>
			{/each}
		</div>
	</div>
	<BarChart
		title="Ausgaben pro Monat {overview.year}"
		empty="Keine Ausgaben in {overview.year}"
		labels={MONTHS}
		values={buckets.map((b) => b.total)}
		format={chf}
		detail={(i) => countText(buckets[i]?.count ?? 0)}
	/>
	<div class="mt-3 flex items-center justify-between border-t border-border pt-3 text-sm">
		<span class="text-muted-foreground">Jahrestotal</span>
		<span class="font-semibold tabular-nums">{chf(yearTotal)}</span>
	</div>
</div>
