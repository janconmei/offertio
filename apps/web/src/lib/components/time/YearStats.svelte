<script lang="ts">
	import type { Client, Project, TimeYearStatistics } from '$lib/api/types';
	import { chf, hours, todayZurich } from '$lib/format';
	import {
		MONTH_LABELS,
		clientsOfProjects,
		monthTotals,
		type ProjectStatus
	} from '$lib/time/year-stats';
	import BarChart from '$lib/components/analytics/BarChart.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { ChevronDown, ChevronLeft, ChevronRight } from '@lucide/svelte';

	/** Twelve bars for the year of the month being viewed; the arrows move that month by a year. */
	let {
		stats,
		projects,
		clients,
		monthFrom
	}: {
		stats: TimeYearStatistics;
		projects: Project[];
		clients: Client[];
		/** First day of the viewed month, 'YYYY-MM-01'. */
		monthFrom: string;
	} = $props();

	type Metric = 'time' | 'value';
	let expanded = $state(false);
	let clientId = $state('');
	let status = $state<ProjectStatus>('all');
	let metric = $state<Metric>('time');

	const statusFilters: { value: ProjectStatus; label: string }[] = [
		{ value: 'all', label: 'Alle' },
		{ value: 'active', label: 'Aktiv' },
		{ value: 'inactive', label: 'Inaktiv' }
	];
	const metricFilters: { value: Metric; label: string }[] = [
		{ value: 'time', label: 'Stunden' },
		{ value: 'value', label: 'Wert' }
	];

	const clientOptions = $derived(clientsOfProjects(clients, projects));
	const totals = $derived(
		monthTotals(stats.rows, projects, { clientId: clientId || undefined, status })
	);
	const values = $derived(totals.map((t) => (metric === 'time' ? t.minutes : t.value)));
	const format = $derived(metric === 'time' ? hours : chf);
	const yearValue = $derived(values.reduce((sum, v) => sum + v, 0));
	const yearEntries = $derived(totals.reduce((sum, t) => sum + t.entryCount, 0));

	const yearHref = (year: number) => `/zeit?monat=${year}${monthFrom.slice(4)}`;
	const canGoForward = $derived(stats.year < Number(todayZurich().slice(0, 4)));
</script>

<section class="mt-6" aria-label="Jahresstatistik">
	<button
		type="button"
		class="flex w-full items-center justify-between py-1 text-sm font-medium text-muted-foreground lg:hidden"
		aria-expanded={expanded}
		onclick={() => (expanded = !expanded)}
	>
		Jahresstatistik
		{#if expanded}
			<ChevronDown class="size-4" aria-hidden="true" />
		{:else}
			<ChevronRight class="size-4" aria-hidden="true" />
		{/if}
	</button>
	<div class={expanded ? 'mt-2 lg:mt-0' : 'hidden lg:block'}>
		<Card.Root>
			<Card.Header class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
				<div class="flex items-center gap-1">
					<Button
						size="icon-sm"
						variant="ghost"
						href={yearHref(stats.year - 1)}
						data-sveltekit-noscroll
						data-sveltekit-keepfocus
						aria-label="Vorheriges Jahr"><ChevronLeft class="size-4" aria-hidden="true" /></Button
					>
					<h2 class="min-w-12 text-center font-semibold tabular-nums">{stats.year}</h2>
					<Button
						size="icon-sm"
						variant="ghost"
						href={canGoForward ? yearHref(stats.year + 1) : undefined}
						disabled={!canGoForward}
						data-sveltekit-noscroll
						data-sveltekit-keepfocus
						aria-label="Nächstes Jahr"><ChevronRight class="size-4" aria-hidden="true" /></Button
					>
				</div>
				<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
					{#if clientOptions.length > 0}
						<NativeSelect class="max-w-48" aria-label="Kunde" bind:value={clientId}>
							<option value="">Alle Kunden</option>
							{#each clientOptions as client (client.id)}
								<option value={client.id}>{client.name}</option>
							{/each}
						</NativeSelect>
					{/if}
					<div class="flex gap-1" role="group" aria-label="Projektstatus">
						{#each statusFilters as filter (filter.value)}
							<Button
								size="sm"
								variant={status === filter.value ? 'secondary' : 'ghost'}
								aria-pressed={status === filter.value}
								onclick={() => (status = filter.value)}>{filter.label}</Button
							>
						{/each}
					</div>
					<div class="flex gap-1" role="group" aria-label="Kennzahl">
						{#each metricFilters as filter (filter.value)}
							<Button
								size="sm"
								variant={metric === filter.value ? 'secondary' : 'ghost'}
								aria-pressed={metric === filter.value}
								onclick={() => (metric = filter.value)}>{filter.label}</Button
							>
						{/each}
					</div>
				</div>
			</Card.Header>
			<Card.Content>
				<BarChart
					title="Jahresstatistik {stats.year}"
					empty="Keine Zeit in {stats.year}"
					labels={MONTH_LABELS}
					{values}
					{format}
				/>
				<div class="mt-4 flex items-baseline justify-between gap-3 border-t border-border pt-3">
					<span class="text-sm text-muted-foreground">Jahrestotal</span>
					<span class="flex items-baseline gap-3">
						<span class="text-sm text-muted-foreground tabular-nums"
							>{yearEntries} {yearEntries === 1 ? 'Eintrag' : 'Einträge'}</span
						>
						<span class="font-semibold tabular-nums">{format(yearValue)}</span>
					</span>
				</div>
			</Card.Content>
		</Card.Root>
	</div>
</section>
