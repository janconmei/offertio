<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import type { Project } from '$lib/api/types';
	import { chf, hours } from '$lib/format';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import ProjectDialog from '$lib/components/time/ProjectDialog.svelte';
	import TaskList from '$lib/components/time/TaskList.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Card from '$lib/components/ui/card';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { ArrowLeft, Eye, EyeOff, MoreHorizontal, Plus } from '@lucide/svelte';

	let { data } = $props();
	let dialogOpen = $state(false);
	let editing = $state<Project | null>(null);
	let showInactive = $state(false);

	const clientName = $derived(new Map(data.clients.map((c) => [c.id, c.name])));
	let query = $state('');
	let clientFilter = $state('');

	const inactiveCount = $derived(data.projects.filter((p) => !p.isActive).length);
	const clientOptions = $derived(
		data.clients.filter((c) => data.projects.some((p) => p.clientId === c.id))
	);
	const filtersActive = $derived(query.trim() !== '' || clientFilter !== '');
	const visible = $derived(
		data.projects.filter((p) => {
			if (!showInactive && !p.isActive) return false;
			if (clientFilter && p.clientId !== clientFilter) return false;
			const q = query.trim().toLowerCase();
			if (!q) return true;
			return [p.name, p.description, ...(data.tasksByProject[p.id] ?? []).map((t) => t.name)].some(
				(v) => v?.toLowerCase().includes(q)
			);
		})
	);

	function resetFilters() {
		query = '';
		clientFilter = '';
	}

	function openNew() {
		editing = null;
		dialogOpen = true;
	}
	function openEdit(project: Project) {
		editing = project;
		dialogOpen = true;
	}

	async function call(action: () => Promise<unknown>, success?: string): Promise<boolean> {
		try {
			await action();
			if (success) toast.success(success);
			await invalidateAll();
			return true;
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Aktion fehlgeschlagen');
			return false;
		}
	}

	async function removeProject(project: Project) {
		const ok = await confirmDialog({
			title: `${project.name} in den Papierkorb verschieben?`,
			description:
				'Aufgaben und erfasste Zeiten werden mitverschoben und lassen sich gemeinsam wiederherstellen.',
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		await call(() => api.delete(`/projects/${project.id}`), 'Projekt in den Papierkorb verschoben');
	}
</script>

<svelte:head><title>Projekte – Offertio</title></svelte:head>

<PageHeader title="Projekte" description="Stundensätze, Budgets und Aufgaben.">
	{#snippet meta()}
		<a
			href="/zeit"
			class="inline-flex items-center gap-1 hover:text-foreground hover:underline focus-visible:underline"
		>
			<ArrowLeft class="size-3.5" aria-hidden="true" /> Zeiterfassung
		</a>
	{/snippet}
	{#snippet actions()}
		<Button onclick={openNew}><Plus class="size-4" aria-hidden="true" /> Neues Projekt</Button>
	{/snippet}
</PageHeader>

{#if data.projects.length > 0}
	<div class="mb-4 flex flex-wrap items-center gap-3">
		<Input
			type="search"
			class="w-full sm:max-w-xs"
			placeholder="Name, Beschreibung oder Aufgabe"
			bind:value={query}
			aria-label="Projekte suchen"
		/>
		{#if clientOptions.length > 0}
			<NativeSelect class="sm:w-52" aria-label="Nach Kunde filtern" bind:value={clientFilter}>
				<option value="">Alle Kunden</option>
				{#each clientOptions as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
			</NativeSelect>
		{/if}
	</div>
{/if}

{#if data.projects.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Noch keine Projekte</p>
		<p class="mt-1 text-sm text-muted-foreground">
			Zeit wird pro Projekt erfasst. Lege dein erstes Projekt an.
		</p>
		<Button class="mt-4" variant="outline" onclick={openNew}>Neues Projekt</Button>
	</div>
{:else if visible.length === 0 && !filtersActive}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Keine aktiven Projekte</p>
		<p class="mt-1 text-sm text-muted-foreground">Inaktive Projekte sind ausgeblendet.</p>
		<Button class="mt-4" variant="outline" size="sm" onclick={() => (showInactive = true)}
			>Inaktive anzeigen</Button
		>
	</div>
{:else if visible.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Keine Treffer</p>
		<p class="mt-1 text-sm text-muted-foreground">Passe Suche oder Filter an.</p>
		<Button class="mt-4" variant="outline" size="sm" onclick={resetFilters}
			>Filter zurücksetzen</Button
		>
	</div>
{:else}
	<div class="grid gap-4 lg:grid-cols-2">
		{#each visible as project (project.id)}
			{@const tasks = data.tasksByProject[project.id] ?? []}
			{@const minutes = data.minutesByProject[project.id] ?? 0}
			{@const budgetMinutes = project.budgetHours ? Math.round(project.budgetHours * 60) : 0}
			{@const percent = budgetMinutes ? Math.round((minutes / budgetMinutes) * 100) : 0}
			<Card.Root class={project.isActive ? '' : 'opacity-60'}>
				<Card.Header>
					<Card.Title class="flex min-w-0 items-center gap-2">
						<span
							class="size-3 shrink-0 rounded-full ring-1 ring-foreground/15 {project.color
								? ''
								: 'bg-muted-foreground'}"
							style={project.color ? `background: ${project.color}` : undefined}
							aria-hidden="true"
						></span>
						<a
							href="/zeit/projekte/{project.id}"
							class="min-w-0 truncate text-left hover:underline focus-visible:underline"
							>{project.name}</a
						>
						{#if !project.isActive}<Badge variant="outline" class="shrink-0">Inaktiv</Badge>{/if}
					</Card.Title>
					<Card.Description class="truncate">
						{project.clientId ? (clientName.get(project.clientId) ?? 'Kunde') : 'Intern'}
					</Card.Description>
					<Card.Action class="-my-1">
						<DropdownMenu.Root>
							<DropdownMenu.Trigger>
								{#snippet child({ props })}
									<Button
										size="icon-sm"
										variant="ghost"
										{...props}
										aria-label="Aktionen für {project.name}"
									>
										<MoreHorizontal class="size-4" aria-hidden="true" />
									</Button>
								{/snippet}
							</DropdownMenu.Trigger>
							<DropdownMenu.Content align="end" class="w-auto min-w-40">
								<DropdownMenu.Item onSelect={() => openEdit(project)}>Bearbeiten</DropdownMenu.Item>
								<DropdownMenu.Item
									onSelect={() =>
										call(
											() => api.patch(`/projects/${project.id}`, { isActive: !project.isActive }),
											project.isActive ? 'Projekt deaktiviert' : 'Projekt aktiviert'
										)}>{project.isActive ? 'Deaktivieren' : 'Aktivieren'}</DropdownMenu.Item
								>
								<DropdownMenu.Separator />
								<DropdownMenu.Item variant="destructive" onSelect={() => removeProject(project)}
									>Löschen</DropdownMenu.Item
								>
							</DropdownMenu.Content>
						</DropdownMenu.Root>
					</Card.Action>
				</Card.Header>
				<Card.Content class="flex flex-1 flex-col">
					{#if project.description}<p class="mb-3 text-sm text-muted-foreground">
							{project.description}
						</p>{/if}
					<dl class="flex flex-wrap gap-x-6 gap-y-2 text-sm">
						<div>
							<dt class="text-xs text-muted-foreground">Stundensatz</dt>
							<dd class="font-medium tabular-nums">{chf(project.hourlyRate)}</dd>
						</div>
						<div>
							<dt class="text-xs text-muted-foreground">Erfasst</dt>
							<dd class="font-medium tabular-nums">{hours(minutes)}</dd>
						</div>
						<div>
							<dt class="text-xs text-muted-foreground">Wert</dt>
							<dd class="font-medium tabular-nums">
								{chf(Math.round((minutes * project.hourlyRate) / 60))}
							</dd>
						</div>
					</dl>
					{#if budgetMinutes}
						<div class="mt-3">
							<div class="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
								<div
									class="h-full rounded-full {percent >= 100
										? 'bg-destructive'
										: percent >= 80
											? 'bg-warning'
											: 'bg-primary'}"
									style="width: {Math.min(percent, 100)}%"
								></div>
							</div>
							<p
								class="mt-1 text-xs tabular-nums {percent >= 100
									? 'text-destructive-ink'
									: percent >= 80
										? 'text-warning-ink'
										: 'text-muted-foreground'}"
							>
								{hours(minutes)} von {hours(budgetMinutes)} · {percent} %
							</p>
						</div>
					{/if}
					<TaskList {project} {tasks} minutesByTask={data.minutesByTask} />
				</Card.Content>
			</Card.Root>
		{/each}
	</div>
{/if}

{#if inactiveCount > 0}
	<div class="mt-3 flex justify-end">
		<Button
			variant="ghost"
			size="sm"
			class="text-muted-foreground"
			onclick={() => (showInactive = !showInactive)}
		>
			{#if showInactive}<EyeOff class="size-3.5" aria-hidden="true" />{:else}<Eye
					class="size-3.5"
					aria-hidden="true"
				/>{/if}
			{showInactive ? 'Inaktive ausblenden' : 'Inaktive anzeigen'}
			<span class="rounded-full bg-muted px-1.5 text-[11px] tabular-nums">{inactiveCount}</span>
		</Button>
	</div>
{/if}

<ProjectDialog bind:open={dialogOpen} project={editing} clients={data.clients} />
