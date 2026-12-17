<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import Fab from '$lib/components/layout/Fab.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Badge } from '$lib/components/ui/badge';
	import * as Table from '$lib/components/ui/table';
	import { Archive, Plus } from '@lucide/svelte';
	import { rowLink } from '$lib/row-link';
	import {
		chf,
		date,
		displayStatus,
		documentLabel,
		DOCUMENT_TYPE_LABELS,
		PIPELINE_STATUS_LABELS,
		STATUS_LABELS,
		STATUS_VARIANT
	} from '$lib/format';

	let { data } = $props();

	type Status = 'all' | 'draft' | 'in_progress' | 'needs_attention' | 'completed';
	const columns = ['draft', 'in_progress', 'needs_attention', 'completed'] as const;
	const parseStatus = (value: string | null): Status =>
		(columns as readonly string[]).includes(value ?? '') ? (value as Status) : 'all';

	// Filter and view live in the URL so coming back from a pipeline restores them. The load
	// only tracks `archiv`, so changing them does not refetch. The search stays local to avoid
	// URL churn per keystroke.
	let query = $state('');
	const statusFilter = $derived(parseStatus(page.url.searchParams.get('status')));
	const view = $derived(page.url.searchParams.get('ansicht') === 'board' ? 'board' : 'list');

	function setParam(name: string, value: string | null) {
		const url = new URL(page.url);
		if (value === null) url.searchParams.delete(name);
		else url.searchParams.set(name, value);
		void goto(url, { replaceState: true, keepFocus: true, noScroll: true });
	}
	function setStatus(value: Status) {
		setParam('status', value === 'all' ? null : value);
	}
	function setView(value: 'list' | 'board') {
		setParam('ansicht', value === 'list' ? null : value);
	}
	const archiveHref = $derived.by(() => {
		const params = new URLSearchParams();
		if (!data.includeArchived) params.set('archiv', '1');
		if (statusFilter !== 'all') params.set('status', statusFilter);
		if (view !== 'list') params.set('ansicht', view);
		const search = params.toString();
		return search ? `/dokumente?${search}` : '/dokumente';
	});

	const clientName = $derived(new Map(data.clients.map((c) => [c.id, c.name])));

	const all = $derived(
		data.pipelines
			.map(({ pipeline, documents }) => {
				const invoices = documents.filter((d) => d.type === 'invoice' && d.status !== 'cancelled');
				const amount =
					invoices.length > 0
						? invoices.reduce((sum, d) => sum + d.total, 0)
						: (documents[0]?.total ?? 0);
				return { pipeline, documents, amount, client: clientName.get(pipeline.clientId) ?? '' };
			})
			.sort((a, b) => b.pipeline.createdAt.localeCompare(a.pipeline.createdAt))
	);
	const rows = $derived(
		all.filter((row) => {
			if (statusFilter !== 'all' && row.pipeline.status !== statusFilter) return false;
			const q = query.trim().toLowerCase();
			if (!q) return true;
			return (
				row.pipeline.title.toLowerCase().includes(q) ||
				row.client.toLowerCase().includes(q) ||
				row.documents.some((d) => d.number?.toLowerCase().includes(q))
			);
		})
	);
	// Counts ignore the search, like the old app's tabs: they describe the whole set.
	const counts = $derived.by(() => {
		const c: Record<Status, number> = {
			all: all.length,
			draft: 0,
			in_progress: 0,
			needs_attention: 0,
			completed: 0
		};
		for (const row of all) c[row.pipeline.status as Status]++;
		return c;
	});

	const filters = [
		{ value: 'all', label: 'Alle' },
		...columns.map((value) => ({ value, label: PIPELINE_STATUS_LABELS[value] ?? value }))
	] as const;

	const chip = (doc: { type: string; number: string | null; status: string }) =>
		doc.number ? documentLabel(doc) : (DOCUMENT_TYPE_LABELS[doc.type] ?? doc.type);
</script>

<svelte:head><title>Dokumente – Offertio</title></svelte:head>

<PageHeader
	title="Dokumente"
	description="Offerten, Rechnungen, Lieferscheine und Gutschriften je Vorgang."
>
	{#snippet actions()}
		<Button href="/dokumente/neu"><Plus class="size-4" aria-hidden="true" /> Neues Dokument</Button>
	{/snippet}
</PageHeader>

<div class="mb-4 space-y-2">
	<div class="flex items-center gap-3">
		<Input
			type="search"
			class="w-full sm:max-w-xs"
			placeholder="Titel, Kunde oder Nummer"
			bind:value={query}
			aria-label="Dokumente suchen"
		/>
		<div
			class="ml-auto hidden rounded-full bg-muted p-0.5 lg:inline-flex"
			role="group"
			aria-label="Ansicht"
		>
			{#each [['list', 'Liste'], ['board', 'Board']] as const as [value, label] (value)}
				<Button
					size="xs"
					variant="ghost"
					class={view === value ? 'bg-card shadow-xs hover:bg-card' : 'text-muted-foreground'}
					aria-pressed={view === value}
					onclick={() => setView(value)}>{label}</Button
				>
			{/each}
		</div>
	</div>
	<div
		class="-mx-4 -my-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
		role="group"
		aria-label="Nach Status filtern"
	>
		{#each filters as filter (filter.value)}
			{@const n = counts[filter.value]}
			<Button
				size="sm"
				class="shrink-0 {statusFilter === filter.value ? '' : 'text-muted-foreground'}"
				variant={statusFilter === filter.value ? 'secondary' : 'ghost'}
				aria-pressed={statusFilter === filter.value}
				onclick={() => setStatus(filter.value)}
			>
				{filter.label}
				{#if n > 0}
					<span
						class="rounded-full px-1.5 text-[11px] tabular-nums {filter.value === 'needs_attention'
							? 'bg-destructive/15 text-destructive-ink'
							: 'bg-muted text-muted-foreground'}">{n}</span
					>
				{/if}
			</Button>
		{/each}
	</div>
</div>

{#snippet list()}
	<div
		class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
	>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-full max-w-0">Vorgang</Table.Head>
					<Table.Head class="hidden sm:table-cell">Status</Table.Head>
					<Table.Head class="hidden md:table-cell">Dokumente</Table.Head>
					<Table.Head class="text-right">Betrag</Table.Head>
					<Table.Head class="hidden text-right lg:table-cell">Erstellt</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as row (row.pipeline.id)}
					{@const href = `/dokumente/${row.pipeline.id}`}
					{@const archived = row.pipeline.archivedAt !== null}
					<Table.Row
						class="cursor-pointer {archived ? 'opacity-60' : ''}"
						onclick={rowLink(href, goto)}
					>
						<Table.Cell class="w-full max-w-0">
							<div class="flex items-center gap-2">
								<a {href} class="block truncate font-medium hover:underline focus-visible:underline"
									>{row.pipeline.title}</a
								>
								{#if archived}<Badge variant="outline">Archiviert</Badge>{/if}
							</div>
							<p class="truncate text-xs text-muted-foreground">{row.client}</p>
							<Badge
								variant={STATUS_VARIANT[row.pipeline.status] ?? 'outline'}
								class="mt-1.5 sm:hidden">{PIPELINE_STATUS_LABELS[row.pipeline.status]}</Badge
							>
						</Table.Cell>
						<Table.Cell class="hidden sm:table-cell">
							<Badge variant={STATUS_VARIANT[row.pipeline.status] ?? 'outline'}
								>{PIPELINE_STATUS_LABELS[row.pipeline.status]}</Badge
							>
						</Table.Cell>
						<Table.Cell class="hidden md:table-cell">
							<div class="flex flex-wrap gap-1">
								{#each row.documents as doc (doc.id)}
									{@const status = displayStatus(doc)}
									<Badge variant={STATUS_VARIANT[status] ?? 'outline'}
										>{chip(doc)} · {STATUS_LABELS[status] ?? status}</Badge
									>
								{/each}
							</div>
						</Table.Cell>
						<Table.Cell
							class="text-right tabular-nums {row.amount === 0 ? 'text-muted-foreground' : ''}"
							>{row.amount === 0 ? '–' : chf(row.amount)}</Table.Cell
						>
						<Table.Cell class="hidden text-right text-muted-foreground tabular-nums lg:table-cell"
							>{date(row.pipeline.createdAt)}</Table.Cell
						>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/snippet}

{#if rows.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">
			{data.pipelines.length === 0 ? 'Noch keine Dokumente' : 'Keine Treffer'}
		</p>
		{#if data.pipelines.length === 0}
			<p class="mt-1 text-sm text-muted-foreground">
				Erstelle dein erstes Dokument, um Offerten, Rechnungen oder Lieferscheine zu versenden.
			</p>
			<Button class="mt-4" variant="outline" href="/dokumente/neu">Neues Dokument</Button>
		{:else}
			<p class="mt-1 text-sm text-muted-foreground">Passe Suche oder Filter an.</p>
			<Button
				class="mt-4"
				variant="outline"
				size="sm"
				onclick={() => {
					query = '';
					setStatus('all');
				}}>Filter zurücksetzen</Button
			>
		{/if}
	</div>
{:else if view === 'list'}
	{@render list()}
{:else}
	<div class="hidden gap-4 overflow-x-auto pb-2 lg:flex">
		{#each columns as column (column)}
			{@const cards = rows.filter((r) => r.pipeline.status === column)}
			<section
				class="min-h-[200px] w-60 shrink-0 rounded-2xl bg-muted/50 p-3 xl:w-auto xl:flex-1"
				aria-label={PIPELINE_STATUS_LABELS[column]}
			>
				<div class="mb-3 flex items-center justify-between">
					<h2 class="text-sm font-medium">{PIPELINE_STATUS_LABELS[column]}</h2>
					<span class="text-sm text-muted-foreground tabular-nums">{cards.length}</span>
				</div>
				<div class="space-y-2">
					{#each cards as row (row.pipeline.id)}
						<a
							href="/dokumente/{row.pipeline.id}"
							class="surface-card block rounded-xl border border-border/80 bg-card p-3 text-sm shadow-xs transition-colors outline-none hover:border-primary/40 hover:shadow-md focus-visible:ring-3 focus-visible:ring-ring/50 {row
								.pipeline.archivedAt
								? 'opacity-60'
								: ''}"
						>
							<p class="font-medium">{row.pipeline.title}</p>
							<p class="text-xs text-muted-foreground">{row.client}</p>
							<div class="mt-2 flex flex-wrap gap-1">
								{#if row.pipeline.archivedAt}<Badge variant="outline">Archiviert</Badge>{/if}
								{#each row.documents as doc (doc.id)}
									{@const status = displayStatus(doc)}
									<Badge variant={STATUS_VARIANT[status] ?? 'outline'}>{documentLabel(doc)}</Badge>
								{/each}
							</div>
							<p
								class="mt-2 text-right font-medium tabular-nums {row.amount === 0
									? 'text-muted-foreground'
									: ''}"
							>
								{row.amount === 0 ? '–' : chf(row.amount)}
							</p>
						</a>
					{/each}
					{#if cards.length === 0}
						<p class="py-4 text-center text-xs text-muted-foreground">Keine Vorgänge</p>
					{/if}
				</div>
			</section>
		{/each}
	</div>
	<div class="lg:hidden">{@render list()}</div>
{/if}

<div class="mt-3 flex justify-end">
	<Button variant="ghost" size="sm" class="text-muted-foreground" href={archiveHref}>
		<Archive class="size-3.5" aria-hidden="true" />
		{data.includeArchived ? 'Archivierte ausblenden' : 'Archivierte anzeigen'}
	</Button>
</div>

<Fab label="Neues Dokument" href="/dokumente/neu" />
