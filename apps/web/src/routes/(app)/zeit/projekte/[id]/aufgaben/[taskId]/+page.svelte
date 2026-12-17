<script lang="ts">
	import type { TimeEntry } from '$lib/api/types';
	import { chf, date, hours, todayZurich } from '$lib/format';
	import { minutesPerDay, projectStats } from '$lib/time/project-stats';
	import BarChart from '$lib/components/analytics/BarChart.svelte';
	import Fab from '$lib/components/layout/Fab.svelte';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import StatCard from '$lib/components/layout/StatCard.svelte';
	import TimeEntryActions from '$lib/components/time/TimeEntryActions.svelte';
	import TimeEntryDialog from '$lib/components/time/TimeEntryDialog.svelte';
	import TimerBar from '$lib/components/time/TimerBar.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Table from '$lib/components/ui/table';
	import { ArrowLeft, Plus } from '@lucide/svelte';

	let { data } = $props();
	let entryOpen = $state(false);
	let editing = $state<TimeEntry | null>(null);

	const project = $derived(data.project);
	const task = $derived(data.task);
	const stats = $derived(projectStats(project, [], data.entries));
	const days = $derived(minutesPerDay(data.entries));
	const tasksByProject = $derived({ [project.id]: data.tasks });
	const sorted = $derived(
		[...data.entries].sort(
			(a, b) => b.date.localeCompare(a.date) || (b.startTime ?? '').localeCompare(a.startTime ?? '')
		)
	);
	const canTrack = $derived(project.isActive && !task.isCompleted);

	function openNew() {
		editing = null;
		entryOpen = true;
	}
	function openEdit(entry: TimeEntry) {
		editing = entry;
		entryOpen = true;
	}
</script>

<svelte:head><title>{task.name} – Offertio</title></svelte:head>

<PageHeader title={task.name} description={project.name}>
	{#snippet meta()}
		<a
			href="/zeit/projekte/{project.id}"
			class="inline-flex items-center gap-1 hover:text-foreground hover:underline focus-visible:underline"
		>
			<ArrowLeft class="size-3.5" aria-hidden="true" />
			{project.name}
		</a>
		{#if task.isCompleted}<Badge variant="outline">Erledigt</Badge>{/if}
	{/snippet}
	{#snippet actions()}
		{#if canTrack}
			<Button variant="outline" onclick={openNew}
				><Plus class="size-4" aria-hidden="true" /> Zeit erfassen</Button
			>
		{/if}
	{/snippet}
</PageHeader>

{#if canTrack || data.running.timer}
	{#key task.id}
		<TimerBar
			running={data.running}
			projects={[project]}
			{tasksByProject}
			lockProject
			lockTaskId={task.id}
		/>
	{/key}
{/if}

<div class="mt-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
	<StatCard label="Aktive Tage" value={String(stats.activeDays)} />
	<StatCard label="Gesamtzeit" value={hours(stats.totalMinutes)} />
	<StatCard label="Ø pro Tag" value={hours(stats.avgMinutesPerDay)} />
	<StatCard label="Wert" value={chf(stats.value)} />
</div>

<Card.Root class="mt-6">
	<Card.Header>
		<Card.Title>Zeit pro Tag</Card.Title>
		<Card.Description>Die letzten 14 Tage mit Einträgen</Card.Description>
	</Card.Header>
	<Card.Content>
		<BarChart
			title="Zeit pro Tag"
			empty="Noch keine Zeit erfasst"
			labels={days.labels}
			values={days.minutes}
			format={hours}
		/>
	</Card.Content>
</Card.Root>

<h2 class="mt-8 mb-4 font-semibold">Einträge</h2>
{#if sorted.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Noch keine Einträge</p>
		<p class="mt-1 text-sm text-muted-foreground">Starte den Timer oder erfasse Zeit manuell.</p>
	</div>
{:else}
	<div
		class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
	>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="hidden sm:table-cell">Datum</Table.Head>
					<Table.Head class="w-full max-w-0">Beschreibung</Table.Head>
					<Table.Head class="hidden md:table-cell">Verrechenbar</Table.Head>
					<Table.Head class="text-right">Dauer</Table.Head>
					<Table.Head class="w-px"><span class="sr-only">Aktionen</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each sorted as entry (entry.id)}
					{@const billing = entry.documentLineId ? 'verrechnet' : entry.isBillable ? 'Ja' : 'Nein'}
					<Table.Row>
						<Table.Cell class="hidden tabular-nums sm:table-cell">{date(entry.date)}</Table.Cell>
						<Table.Cell class="w-full max-w-0">
							<p class="truncate font-medium sm:hidden">{date(entry.date)}</p>
							<p class="truncate text-sm" title={entry.description ?? undefined}>
								{entry.description ?? ''}
							</p>
						</Table.Cell>
						<Table.Cell class="hidden md:table-cell">{billing}</Table.Cell>
						<Table.Cell class="text-right font-medium tabular-nums"
							>{hours(entry.durationMinutes)}</Table.Cell
						>
						<Table.Cell class="w-px">
							<TimeEntryActions
								{entry}
								projectName={project.name}
								canContinue={canTrack}
								onedit={openEdit}
							/>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}

{#if canTrack}<Fab label="Zeit erfassen" onclick={openNew} />{/if}

<TimeEntryDialog
	bind:open={entryOpen}
	entry={editing}
	projects={[project]}
	{tasksByProject}
	defaultDate={todayZurich()}
	defaultTaskId={task.id}
/>
