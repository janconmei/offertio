<script lang="ts">
	import type { TimeEntry } from '$lib/api/types';
	import { chf, hours, todayZurich } from '$lib/format';
	import { monthTotals, quickStartProjects } from '$lib/time/year-stats';
	import { cn } from '$lib/utils';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import QuickStart from '$lib/components/time/QuickStart.svelte';
	import TimerBar from '$lib/components/time/TimerBar.svelte';
	import YearStats from '$lib/components/time/YearStats.svelte';
	import TimeEntryActions from '$lib/components/time/TimeEntryActions.svelte';
	import TimeEntryDialog from '$lib/components/time/TimeEntryDialog.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { ChevronLeft, ChevronRight, Plus } from '@lucide/svelte';

	let { data } = $props();
	let dialogOpen = $state(false);
	let editing = $state<TimeEntry | null>(null);

	const projectById = $derived(new Map(data.projects.map((p) => [p.id, p])));
	const taskName = $derived((entry: TimeEntry) =>
		entry.taskId
			? (data.tasksByProject[entry.projectId]?.find((t) => t.id === entry.taskId)?.name ?? '')
			: ''
	);

	const byDate = $derived.by(() => {
		const groups = new Map<string, TimeEntry[]>();
		for (const entry of [...data.entries].sort((a, b) => b.date.localeCompare(a.date))) {
			groups.set(entry.date, [...(groups.get(entry.date) ?? []), entry]);
		}
		return [...groups.entries()];
	});
	const totalMinutes = $derived(data.entries.reduce((s, e) => s + e.durationMinutes, 0));
	const billableMinutes = $derived(
		data.entries.filter((e) => e.isBillable).reduce((s, e) => s + e.durationMinutes, 0)
	);

	const monthValue = $derived(
		monthTotals(data.yearStats.rows, data.projects)[Number(data.month.from.slice(5, 7)) - 1]
			?.value ?? 0
	);
	const quickStart = $derived(quickStartProjects(data.yearStats.rows, data.projects));

	const activeProjects = $derived(data.projects.filter((p) => p.isActive));
	// Nachtragen im Vormonat: the new entry must land in the month being viewed.
	const defaultDate = $derived.by(() => {
		const today = todayZurich();
		return today >= data.month.from && today <= data.month.to ? today : data.month.from;
	});
	const rowGrid =
		'grid grid-cols-[minmax(0,1fr)_auto_6.25rem] items-center gap-x-3 px-3 py-2.5 text-sm lg:grid-cols-[minmax(0,1fr)_7rem_4rem_12rem]';
	const weekday = new Intl.DateTimeFormat('de-CH', {
		weekday: 'short',
		day: '2-digit',
		month: '2-digit',
		timeZone: 'UTC'
	});

	function openNew() {
		editing = null;
		dialogOpen = true;
	}
	function openEdit(entry: TimeEntry) {
		editing = entry;
		dialogOpen = true;
	}
</script>

<svelte:head><title>Zeiterfassung – Offertio</title></svelte:head>

<PageHeader title="Zeiterfassung" description="Timer, Einträge und Projekte.">
	{#snippet actions()}
		<Button variant="ghost" href="/zeit/projekte">Projekte</Button>
		{#if activeProjects.length > 0}
			<Button variant="outline" onclick={openNew}
				><Plus class="size-4" aria-hidden="true" /> Zeit erfassen</Button
			>
		{/if}
	{/snippet}
</PageHeader>

{#if activeProjects.length === 0 && !data.running.timer}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">
			{data.projects.length === 0 ? 'Noch kein Projekt' : 'Kein aktives Projekt'}
		</p>
		<p class="mt-1 text-sm text-muted-foreground">
			Zeit wird pro Projekt erfasst. Lege zuerst ein Projekt an.
		</p>
		<Button class="mt-4" variant="outline" href="/zeit/projekte">Projekt anlegen</Button>
	</div>
{:else}
	<TimerBar running={data.running} projects={data.projects} tasksByProject={data.tasksByProject} />
	{#if !data.running.timer}
		<QuickStart projects={quickStart} />
	{/if}
{/if}

{#if data.projects.length > 0}
	<YearStats
		stats={data.yearStats}
		projects={data.projects}
		clients={data.clients}
		monthFrom={data.month.from}
	/>

	<div class="mt-8 mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
		<div class="flex items-center gap-1">
			<Button
				size="icon-sm"
				variant="ghost"
				href="/zeit?monat={data.month.previous}"
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
				aria-label="Vorheriger Monat"><ChevronLeft class="size-4" aria-hidden="true" /></Button
			>
			<h2 class="min-w-36 text-center font-semibold">{data.month.label}</h2>
			<Button
				size="icon-sm"
				variant="ghost"
				href="/zeit?monat={data.month.next}"
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
				aria-label="Nächster Monat"><ChevronRight class="size-4" aria-hidden="true" /></Button
			>
		</div>
		<p class="text-sm text-muted-foreground tabular-nums">
			<span class="font-semibold text-foreground">{hours(totalMinutes)}</span> erfasst · {hours(
				billableMinutes
			)} verrechenbar · {chf(monthValue)} Wert
		</p>
	</div>

	{#if byDate.length === 0}
		<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
			<p class="font-medium">Keine Einträge in diesem Monat</p>
			<p class="mt-1 text-sm text-muted-foreground">Starte den Timer oder erfasse Zeit manuell.</p>
			{#if activeProjects.length > 0}
				<Button class="mt-4" variant="outline" onclick={openNew}>Zeit erfassen</Button>
			{/if}
		</div>
	{:else}
		<div
			class="surface-card divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
		>
			{#each byDate as [day, entries] (day)}
				<section>
					<div class={cn(rowGrid, 'bg-muted/40 py-1.5 text-xs font-medium')}>
						<h3 class="lg:col-span-2">{weekday.format(new Date(`${day}T00:00:00Z`))}</h3>
						<span class="text-right tabular-nums"
							>{hours(entries.reduce((s, e) => s + e.durationMinutes, 0))}</span
						>
					</div>
					<ul class="divide-y divide-border/70">
						{#each entries as entry (entry.id)}
							{@const project = projectById.get(entry.projectId)}
							{@const range =
								entry.startTime && entry.endTime ? `${entry.startTime}–${entry.endTime}` : ''}
							{@const meta = [taskName(entry), entry.description].filter(Boolean).join(' · ')}
							{@const narrow = [
								range,
								entry.documentLineId ? 'verrechnet' : entry.isBillable ? '' : 'nicht verrechenbar'
							]
								.filter(Boolean)
								.join(' · ')}
							<li class={rowGrid}>
								<div class="flex min-w-0 items-center gap-2.5">
									<span
										class="size-2.5 shrink-0 rounded-full ring-1 ring-foreground/15"
										style="background: {project?.color ?? 'var(--muted-foreground)'}"
										aria-hidden="true"
									></span>
									<div class="flex min-w-0 flex-col lg:flex-row lg:items-baseline lg:gap-2">
										<span class="truncate font-medium">{project?.name ?? 'Projekt'}</span>
										<span
											class="truncate text-xs text-muted-foreground lg:text-sm"
											title={meta || undefined}
											><span class="lg:hidden">{narrow}{narrow && meta ? ' · ' : ''}</span
											>{meta}</span
										>
										{#if !entry.isBillable && !entry.documentLineId}
											<Badge variant="outline" class="hidden shrink-0 lg:inline-flex"
												>nicht verrechenbar</Badge
											>
										{/if}
									</div>
								</div>
								<span class="hidden text-right text-muted-foreground tabular-nums lg:block"
									>{range}</span
								>
								<span class="text-right font-medium tabular-nums"
									>{hours(entry.durationMinutes)}</span
								>
								<TimeEntryActions
									{entry}
									projectName={project?.name ?? 'Projekt'}
									canContinue={project?.isActive ?? false}
									onedit={openEdit}
								/>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
	{/if}
{/if}

<TimeEntryDialog
	bind:open={dialogOpen}
	entry={editing}
	projects={data.projects.filter((p) => p.isActive || p.id === editing?.projectId)}
	tasksByProject={data.tasksByProject}
	{defaultDate}
/>
