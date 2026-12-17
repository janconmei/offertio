<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { TimeEntry } from '$lib/api/types';
	import { chf, date, hours, todayZurich } from '$lib/format';
	import { minutesPerDay, projectStats } from '$lib/time/project-stats';
	import BarChart from '$lib/components/analytics/BarChart.svelte';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import StatCard from '$lib/components/layout/StatCard.svelte';
	import ProjectDialog from '$lib/components/time/ProjectDialog.svelte';
	import TaskList from '$lib/components/time/TaskList.svelte';
	import TimeEntryActions from '$lib/components/time/TimeEntryActions.svelte';
	import TimeEntryDialog from '$lib/components/time/TimeEntryDialog.svelte';
	import TimerBar from '$lib/components/time/TimerBar.svelte';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import * as Table from '$lib/components/ui/table';
	import { ArrowLeft, Plus } from '@lucide/svelte';

	let { data } = $props();
	let projectOpen = $state(false);
	let entryOpen = $state(false);
	let editing = $state<TimeEntry | null>(null);

	const project = $derived(data.project);
	const stats = $derived(projectStats(project, data.tasks, data.entries));
	const days = $derived(minutesPerDay(data.entries));
	const tasksByProject = $derived({ [project.id]: data.tasks });
	const taskName = $derived(new Map(data.tasks.map((t) => [t.id, t.name])));
	const clientName = $derived(
		project.clientId
			? (data.clients.find((c) => c.id === project.clientId)?.name ?? 'Kunde')
			: 'Intern'
	);
	const sorted = $derived(
		[...data.entries].sort(
			(a, b) => b.date.localeCompare(a.date) || (b.startTime ?? '').localeCompare(a.startTime ?? '')
		)
	);
	const budgetMinutes = $derived(project.budgetHours ? Math.round(project.budgetHours * 60) : 0);

	function openNew() {
		editing = null;
		entryOpen = true;
	}
	function openEdit(entry: TimeEntry) {
		editing = entry;
		entryOpen = true;
	}

	async function toggleActive() {
		try {
			await api.patch(`/projects/${project.id}`, { isActive: !project.isActive });
			toast.success(project.isActive ? 'Projekt deaktiviert' : 'Projekt aktiviert');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Aktion fehlgeschlagen');
		}
	}
</script>

<svelte:head><title>{project.name} – Offertio</title></svelte:head>

<PageHeader title={project.name} description="{clientName} · {chf(project.hourlyRate)} pro Stunde">
	{#snippet meta()}
		<a
			href="/zeit/projekte"
			class="inline-flex items-center gap-1 hover:text-foreground hover:underline focus-visible:underline"
		>
			<ArrowLeft class="size-3.5" aria-hidden="true" /> Projekte
		</a>
		{#if !project.isActive}<Badge variant="outline">Inaktiv</Badge>{/if}
	{/snippet}
	{#snippet actions()}
		<Button variant="ghost" onclick={toggleActive}
			>{project.isActive ? 'Deaktivieren' : 'Aktivieren'}</Button
		>
		<Button variant="ghost" onclick={() => (projectOpen = true)}>Bearbeiten</Button>
		{#if project.isActive}
			<Button variant="outline" onclick={openNew}
				><Plus class="size-4" aria-hidden="true" /> Zeit erfassen</Button
			>
		{/if}
	{/snippet}
</PageHeader>

{#if project.isActive || data.running.timer}
	{#key project.id}
		<TimerBar running={data.running} projects={[project]} {tasksByProject} lockProject />
	{/key}
{/if}

<div class="mt-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
	<StatCard label="Gesamtzeit" value={hours(stats.totalMinutes)} />
	<StatCard label="Wert" value={chf(stats.value)} />
	<StatCard label="Aktive Tage" value={String(stats.activeDays)} />
	<StatCard label="Ø pro Tag" value={hours(stats.avgMinutesPerDay)} />
	<StatCard label="Offene Aufgaben" value={String(stats.openTasks)} />
	{#if stats.budgetPercent !== null}
		<StatCard
			label="Budget"
			value="{stats.budgetPercent} %"
			hint="{hours(stats.totalMinutes)} von {hours(budgetMinutes)}"
		/>
	{/if}
</div>

<div class="mt-6 grid gap-6 lg:grid-cols-2">
	<Card.Root>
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
	<Card.Root>
		<Card.Content class="flex flex-1 flex-col">
			<TaskList {project} tasks={data.tasks} minutesByTask={stats.minutesByTask} />
		</Card.Content>
	</Card.Root>
</div>

<h2 class="mt-8 mb-4 font-semibold">Einträge</h2>
{#if sorted.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Noch keine Einträge</p>
		<p class="mt-1 text-sm text-muted-foreground">
			{project.isActive
				? 'Starte den Timer oder erfasse Zeit manuell.'
				: 'Das Projekt ist inaktiv.'}
		</p>
	</div>
{:else}
	<div
		class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
	>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="hidden sm:table-cell">Datum</Table.Head>
					<Table.Head class="w-full max-w-0">Aufgabe und Beschreibung</Table.Head>
					<Table.Head class="hidden lg:table-cell">Von–Bis</Table.Head>
					<Table.Head class="hidden md:table-cell">Verrechenbar</Table.Head>
					<Table.Head class="text-right">Dauer</Table.Head>
					<Table.Head class="w-px"><span class="sr-only">Aktionen</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each sorted as entry (entry.id)}
					{@const task = entry.taskId ? taskName.get(entry.taskId) : undefined}
					{@const range =
						entry.startTime && entry.endTime ? `${entry.startTime}–${entry.endTime}` : ''}
					{@const billing = entry.documentLineId ? 'verrechnet' : entry.isBillable ? 'Ja' : 'Nein'}
					<Table.Row>
						<Table.Cell class="hidden tabular-nums sm:table-cell">{date(entry.date)}</Table.Cell>
						<Table.Cell class="w-full max-w-0">
							<p class="truncate font-medium">{task ?? 'Ohne Aufgabe'}</p>
							<p
								class="truncate text-xs text-muted-foreground"
								title={entry.description ?? undefined}
							>
								<span class="sm:hidden">{date(entry.date)}{entry.description ? ' · ' : ''}</span>
								{entry.description ?? ''}
								{#if !entry.isBillable && !entry.documentLineId}<span class="md:hidden">
										· nicht verrechenbar</span
									>{/if}
							</p>
						</Table.Cell>
						<Table.Cell class="hidden text-muted-foreground tabular-nums lg:table-cell"
							>{range}</Table.Cell
						>
						<Table.Cell class="hidden md:table-cell">{billing}</Table.Cell>
						<Table.Cell class="text-right font-medium tabular-nums"
							>{hours(entry.durationMinutes)}</Table.Cell
						>
						<Table.Cell class="w-px">
							<TimeEntryActions
								{entry}
								projectName={project.name}
								canContinue={project.isActive}
								onedit={openEdit}
							/>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}

<TimeEntryDialog
	bind:open={entryOpen}
	entry={editing}
	projects={[project]}
	{tasksByProject}
	defaultDate={todayZurich()}
/>
<ProjectDialog bind:open={projectOpen} {project} clients={data.clients} />
