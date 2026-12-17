<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { chf, date, dateTime, documentLabel, hours } from '$lib/format';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import * as Table from '$lib/components/ui/table';

	let { data } = $props();
	let busy = $state<string | null>(null);
	let query = $state('');
	let kind = $state('all');

	type Row = {
		kind: string;
		id: string;
		title: string;
		detail: string;
		amount?: string;
		deletedAt: string | null;
	};
	type Section = { kind: string; title: string; amountLabel?: string; rows: Row[] };

	const sections = $derived.by((): Section[] => {
		const t = data.trash;
		const all: Section[] = [
			{
				kind: 'client',
				title: 'Kunden',
				rows: t.clients.map((c) => ({
					kind: 'client',
					id: c.id,
					title: c.name,
					detail: `${c.postalCode} ${c.city}`,
					deletedAt: c.deletedAt
				}))
			},
			{
				kind: 'pipeline',
				title: 'Vorgänge',
				rows: t.pipelines.map((p) => ({
					kind: 'pipeline',
					id: p.id,
					title: p.title,
					detail: data.clientNames[p.clientId] ?? '',
					deletedAt: p.deletedAt
				}))
			},
			{
				kind: 'document',
				title: 'Dokumente',
				amountLabel: 'Betrag',
				rows: t.documents.map((d) => ({
					kind: 'document',
					id: d.id,
					title: documentLabel(d),
					detail: data.pipelineTitles[d.pipelineId] ?? 'Vorgang',
					amount: chf(d.total),
					deletedAt: d.deletedAt
				}))
			},
			{
				kind: 'catalog_item',
				title: 'Artikel',
				amountLabel: 'Preis',
				rows: t.catalogItems.map((i) => ({
					kind: 'catalog_item',
					id: i.id,
					title: i.name,
					detail: i.description ?? '',
					amount: chf(i.unitPrice),
					deletedAt: i.deletedAt
				}))
			},
			{
				kind: 'project',
				title: 'Projekte',
				rows: t.projects.map((p) => ({
					kind: 'project',
					id: p.id,
					title: p.name,
					detail: 'inklusive Aufgaben und Zeiteinträgen',
					deletedAt: p.deletedAt
				}))
			},
			{
				kind: 'task',
				title: 'Aufgaben',
				rows: t.tasks.map((task) => ({
					kind: 'task',
					id: task.id,
					title: task.name,
					detail: `${data.projectNames[task.projectId] ?? 'Projekt'} · inklusive Zeiteinträgen`,
					deletedAt: task.deletedAt
				}))
			},
			{
				kind: 'time_entry',
				title: 'Zeiteinträge',
				amountLabel: 'Dauer',
				rows: t.timeEntries.map((e) => ({
					kind: 'time_entry',
					id: e.id,
					title: data.projectNames[e.projectId] ?? 'Projekt',
					detail: [date(e.date), e.description].filter(Boolean).join(' · '),
					amount: hours(e.durationMinutes),
					deletedAt: e.deletedAt
				}))
			},
			{
				kind: 'expense',
				title: 'Ausgaben',
				amountLabel: 'Betrag',
				rows: t.expenses.map((e) => ({
					kind: 'expense',
					id: e.id,
					title: e.vendor,
					detail: `${date(e.date)} · ${e.description}`,
					amount: chf(e.amount),
					deletedAt: e.deletedAt
				}))
			}
		];
		return all.filter((s) => s.rows.length > 0);
	});

	// Computed on the unfiltered sections, so a search without hits keeps the chosen type.
	const activeKind = $derived(sections.some((s) => s.kind === kind) ? kind : 'all');
	const total = $derived(sections.reduce((n, s) => n + s.rows.length, 0));
	const visible = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return sections
			.filter((s) => activeKind === 'all' || s.kind === activeKind)
			.map((s) => ({
				...s,
				rows: s.rows.filter(
					(r) => !q || r.title.toLowerCase().includes(q) || r.detail.toLowerCase().includes(q)
				)
			}))
			.filter((s) => s.rows.length > 0);
	});

	function resetFilters() {
		query = '';
		kind = 'all';
	}

	async function restore(row: Row) {
		busy = row.id;
		try {
			await api.post(`/trash/${row.kind}/${row.id}/restore`, {});
			toast.success(
				row.kind === 'time_entry'
					? 'Zeiteintrag wiederhergestellt'
					: `«${row.title}» wiederhergestellt`
			);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Wiederherstellen fehlgeschlagen');
		} finally {
			busy = null;
		}
	}
</script>

<svelte:head><title>Papierkorb – Offertio</title></svelte:head>
<PageHeader
	title="Papierkorb"
	description="Gelöschte Einträge lassen sich jederzeit wiederherstellen."
/>

{#if sections.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Der Papierkorb ist leer</p>
		<p class="mt-1 text-sm text-muted-foreground">Was du löschst, landet hier.</p>
	</div>
{:else}
	<div class="mb-4 space-y-2">
		<Input
			type="search"
			class="w-full sm:max-w-xs"
			placeholder="Name oder Beschreibung"
			bind:value={query}
			aria-label="Papierkorb durchsuchen"
		/>
		{#if sections.length > 1}
			<div
				class="-mx-4 -my-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
				role="group"
				aria-label="Nach Typ filtern"
			>
				{#each [{ kind: 'all', title: 'Alle', n: total }, ...sections.map( (s) => ({ kind: s.kind, title: s.title, n: s.rows.length }) )] as filter (filter.kind)}
					<Button
						size="sm"
						class="shrink-0 {activeKind === filter.kind ? '' : 'text-muted-foreground'}"
						variant={activeKind === filter.kind ? 'secondary' : 'ghost'}
						aria-pressed={activeKind === filter.kind}
						onclick={() => (kind = filter.kind)}
					>
						{filter.title}
						<span
							class="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums"
							>{filter.n}</span
						>
					</Button>
				{/each}
			</div>
		{/if}
	</div>

	{#if visible.length === 0}
		<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
			<p class="font-medium">Keine Treffer</p>
			<p class="mt-1 text-sm text-muted-foreground">Passe Suche oder Filter an.</p>
			<Button class="mt-4" variant="outline" size="sm" onclick={resetFilters}
				>Filter zurücksetzen</Button
			>
		</div>
	{:else}
		<div class="space-y-6">
			{#each visible as section (section.kind)}
				<section>
					<h2 id="trash-{section.kind}" class="mb-2 flex items-baseline gap-2 text-sm font-medium">
						{section.title}
						<span class="text-muted-foreground tabular-nums">{section.rows.length}</span>
					</h2>
					<div
						class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
					>
						<Table.Root aria-labelledby="trash-{section.kind}">
							<Table.Header class="hidden lg:table-header-group">
								<Table.Row>
									<Table.Head class="w-full max-w-0">Eintrag</Table.Head>
									{#if section.amountLabel}
										<Table.Head class="text-right">{section.amountLabel}</Table.Head>
									{/if}
									<Table.Head class="text-right">Gelöscht</Table.Head>
									<Table.Head class="w-px"><span class="sr-only">Aktion</span></Table.Head>
								</Table.Row>
							</Table.Header>
							<Table.Body>
								{#each section.rows as row (row.id)}
									<Table.Row>
										<Table.Cell class="w-full max-w-0">
											<span class="block truncate font-medium">{row.title}</span>
											{#if row.detail}
												<p class="truncate text-xs text-muted-foreground">{row.detail}</p>
											{/if}
											<p
												class="flex flex-wrap gap-x-2 text-xs text-muted-foreground tabular-nums lg:hidden"
											>
												{#if row.amount}<span>{row.amount}</span>{/if}
												{#if row.deletedAt}<span>Gelöscht {dateTime(row.deletedAt)}</span>{/if}
											</p>
										</Table.Cell>
										{#if section.amountLabel}
											<Table.Cell class="hidden text-right tabular-nums lg:table-cell"
												>{row.amount}</Table.Cell
											>
										{/if}
										<Table.Cell
											class="hidden text-right text-muted-foreground tabular-nums lg:table-cell"
											>{row.deletedAt ? dateTime(row.deletedAt) : ''}</Table.Cell
										>
										<Table.Cell class="text-right">
											<Button
												size="xs"
												variant="ghost"
												disabled={busy !== null}
												aria-label="{row.title} {row.detail} wiederherstellen"
												onclick={() => restore(row)}
											>
												Wiederherstellen
											</Button>
										</Table.Cell>
									</Table.Row>
								{/each}
							</Table.Body>
						</Table.Root>
					</div>
				</section>
			{/each}
		</div>
	{/if}
{/if}
