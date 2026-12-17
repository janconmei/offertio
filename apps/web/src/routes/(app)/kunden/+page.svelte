<script lang="ts">
	import { tagVariant } from '$lib/clients/tags';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import Fab from '$lib/components/layout/Fab.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Badge } from '$lib/components/ui/badge';
	import * as Table from '$lib/components/ui/table';
	import { Clock, Plus } from '@lucide/svelte';
	import { chf } from '$lib/format';
	import { rowLink } from '$lib/row-link';
	import { clientKpis, inactivity, relativeDate } from '$lib/clients/kpis';

	let { data } = $props();

	type TypeFilter = 'all' | 'company' | 'individual';
	const parseType = (value: string | null): TypeFilter =>
		value === 'company' || value === 'individual' ? value : 'all';

	// Type and tags live in the URL so coming back from a client restores them.
	let query = $state('');
	const typeFilter = $derived(parseType(page.url.searchParams.get('typ')));
	const selectedTags = $derived(page.url.searchParams.getAll('tag'));

	const navigate = (url: URL | string) =>
		goto(url, { replaceState: true, keepFocus: true, noScroll: true });

	function setType(value: TypeFilter) {
		const url = new URL(page.url);
		if (value === 'all') url.searchParams.delete('typ');
		else url.searchParams.set('typ', value);
		void navigate(url);
	}
	function toggleTag(tag: string) {
		const url = new URL(page.url);
		const next = selectedTags.includes(tag)
			? selectedTags.filter((t) => t !== tag)
			: [...selectedTags, tag];
		url.searchParams.delete('tag');
		for (const t of next) url.searchParams.append('tag', t);
		void navigate(url);
	}
	function clearTags() {
		const url = new URL(page.url);
		url.searchParams.delete('tag');
		void navigate(url);
	}
	function resetFilters() {
		query = '';
		void navigate(page.url.pathname);
	}

	const sorted = $derived([...data.clients].sort((a, b) => a.name.localeCompare(b.name, 'de-CH')));
	const kpis = $derived(clientKpis(data.pipelines, data.payments));
	// Summed over the listed clients: pipelines also hold those of deleted clients.
	const totalRevenue = $derived(
		data.clients.reduce((sum, c) => sum + (kpis.get(c.id)?.revenue ?? 0), 0)
	);
	const allTags = $derived(
		[...new Set(data.clients.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b, 'de'))
	);
	const counts = $derived({
		all: data.clients.length,
		company: data.clients.filter((c) => c.type === 'company').length,
		individual: data.clients.filter((c) => c.type === 'individual').length
	});
	const filters = [
		{ value: 'all', label: 'Alle' },
		{ value: 'company', label: 'Firmen' },
		{ value: 'individual', label: 'Privatpersonen' }
	] as const;

	const filtered = $derived(
		sorted.filter((c) => {
			if (typeFilter !== 'all' && c.type !== typeFilter) return false;
			if (!selectedTags.every((tag) => c.tags.includes(tag))) return false;
			const q = query.trim().toLowerCase();
			if (!q) return true;
			return [c.name, c.companyName, c.city, c.email, ...c.tags].some((v) =>
				v?.toLowerCase().includes(q)
			);
		})
	);

	const description = $derived(
		`${data.clients.length === 1 ? '1 Kunde' : `${data.clients.length} Kunden`}${
			totalRevenue > 0 ? ` · ${chf(totalRevenue)} bezahlter Umsatz` : ''
		}`
	);
</script>

<svelte:head>
	<title>Kunden – Offertio</title>
</svelte:head>

<PageHeader title="Kunden" {description}>
	{#snippet actions()}
		<Button href="/kunden/neu"><Plus class="size-4" aria-hidden="true" /> Neuer Kunde</Button>
	{/snippet}
</PageHeader>

<div class="mb-4 space-y-2">
	<Input
		type="search"
		class="w-full sm:max-w-xs"
		placeholder="Name, Ort, E-Mail oder Tag"
		bind:value={query}
		aria-label="Kunden suchen"
	/>
	<div
		class="-mx-4 -my-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
		role="group"
		aria-label="Nach Typ filtern"
	>
		{#each filters as filter (filter.value)}
			{@const n = counts[filter.value]}
			<Button
				size="sm"
				class="shrink-0 {typeFilter === filter.value ? '' : 'text-muted-foreground'}"
				variant={typeFilter === filter.value ? 'secondary' : 'ghost'}
				aria-pressed={typeFilter === filter.value}
				onclick={() => setType(filter.value)}
			>
				{filter.label}
				{#if n > 0}
					<span class="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums"
						>{n}</span
					>
				{/if}
			</Button>
		{/each}
	</div>
	{#if allTags.length > 0}
		<div
			class="-mx-4 -my-1 flex [scrollbar-width:none] items-center gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
			role="group"
			aria-label="Nach Tag filtern"
		>
			<span class="mr-1 shrink-0 text-sm text-muted-foreground">Tags</span>
			{#each allTags as tag (tag)}
				<Button
					size="xs"
					class="shrink-0 {selectedTags.includes(tag) ? '' : 'text-muted-foreground'}"
					variant={selectedTags.includes(tag) ? 'secondary' : 'ghost'}
					aria-pressed={selectedTags.includes(tag)}
					onclick={() => toggleTag(tag)}>{tag}</Button
				>
			{/each}
			{#if selectedTags.length > 0}
				<Button size="xs" variant="ghost" class="shrink-0" onclick={clearTags}
					>Filter löschen</Button
				>
			{/if}
		</div>
	{/if}
</div>

{#if filtered.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">{data.clients.length === 0 ? 'Noch keine Kunden' : 'Keine Treffer'}</p>
		{#if data.clients.length === 0}
			<p class="mt-1 text-sm text-muted-foreground">
				Lege deinen ersten Kunden an, um Offerten und Rechnungen zu schreiben.
			</p>
			<Button class="mt-4" variant="outline" href="/kunden/neu">Neuer Kunde</Button>
		{:else}
			<p class="mt-1 text-sm text-muted-foreground">Passe Suche oder Filter an.</p>
			<Button class="mt-4" variant="outline" size="sm" onclick={resetFilters}
				>Filter zurücksetzen</Button
			>
		{/if}
	</div>
{:else}
	<div
		class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
	>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="w-full max-w-0">Name</Table.Head>
					<Table.Head class="hidden xl:table-cell">Ort</Table.Head>
					<Table.Head class="hidden xl:table-cell">E-Mail</Table.Head>
					<Table.Head class="text-right">Umsatz</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each filtered as client (client.id)}
					{@const href = `/kunden/${client.id}`}
					{@const kpi = kpis.get(client.id)}
					{@const state = inactivity(kpi?.lastActivity ?? null)}
					{@const documents = kpi?.documents ?? 0}
					{@const revenue = kpi?.revenue ?? 0}
					<Table.Row class="cursor-pointer" onclick={rowLink(href, goto)}>
						<Table.Cell class="w-full max-w-0">
							<div class="flex items-center gap-2">
								<a {href} class="block truncate font-medium hover:underline focus-visible:underline"
									>{client.name}</a
								>
								<span class="hidden shrink-0 text-xs text-muted-foreground sm:inline"
									>{client.type === 'company' ? 'Firma' : 'Privatperson'}</span
								>
								{#if state !== 'active'}
									<Badge
										variant={state === 'warning' ? 'warning' : 'destructive'}
										class="hidden sm:inline-flex"
									>
										<Clock aria-hidden="true" />
										<span class="sr-only">Letzter Kontakt:</span>
										{relativeDate(kpi?.lastActivity ?? null)}
									</Badge>
								{/if}
							</div>
							<p class="truncate text-xs text-muted-foreground xl:hidden">
								{client.postalCode}
								{client.city}{client.email || client.phone
									? ` · ${client.email ?? client.phone}`
									: ''}
							</p>
							{#if client.tags.length > 0}
								<div class="mt-1.5 flex flex-wrap gap-1">
									{#each client.tags.slice(0, 3) as tag (tag)}
										<Badge variant={tagVariant(tag)}>{tag}</Badge>
									{/each}
									{#if client.tags.length > 3}
										<Badge variant="outline">+{client.tags.length - 3}</Badge>
									{/if}
								</div>
							{/if}
						</Table.Cell>
						<Table.Cell class="hidden text-muted-foreground xl:table-cell"
							>{client.postalCode} {client.city}</Table.Cell
						>
						<Table.Cell class="hidden text-muted-foreground xl:table-cell">
							<span class="block max-w-56 truncate">{client.email ?? '–'}</span>
						</Table.Cell>
						<Table.Cell class="text-right tabular-nums">
							<p class={revenue === 0 ? 'text-muted-foreground' : ''}>
								{revenue === 0 ? '–' : chf(revenue)}
							</p>
							<p class="text-xs text-muted-foreground">
								{documents === 1 ? '1 Dokument' : `${documents} Dokumente`}
							</p>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}

<Fab label="Neuer Kunde" href="/kunden/neu" />
