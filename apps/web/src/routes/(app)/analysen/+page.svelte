<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import {
		chf,
		EXPENSE_CATEGORY_LABELS,
		hours,
		quantity,
		STATUS_LABELS,
		todayZurich
	} from '$lib/format';
	import {
		ALL_PERIOD,
		analyticsHref,
		bucketLabels,
		CUSTOM_PERIOD,
		PERIOD_PRESETS
	} from '$lib/analytics/period';
	import {
		createSectionStore,
		DEFAULT_PREFS,
		toggleCollapsed,
		type SectionId,
		type SectionPrefs
	} from '$lib/analytics/sections';
	import { segmentColor, STATUS_COLORS } from '$lib/analytics/charts';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import StatCard from '$lib/components/layout/StatCard.svelte';
	import AnalyticsSection from '$lib/components/analytics/AnalyticsSection.svelte';
	import BarChart from '$lib/components/analytics/BarChart.svelte';
	import ChartCard from '$lib/components/analytics/ChartCard.svelte';
	import DonutChart from '$lib/components/analytics/DonutChart.svelte';
	import GroupedBars from '$lib/components/analytics/GroupedBars.svelte';
	import RankedBars from '$lib/components/analytics/RankedBars.svelte';
	import SectionOrderDialog from '$lib/components/analytics/SectionOrderDialog.svelte';
	import Treemap from '$lib/components/analytics/Treemap.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Settings2 } from '@lucide/svelte';

	let { data } = $props();

	const report = $derived(data.report);
	const kpis = $derived(report.kpis);
	const labels = $derived(bucketLabels(report.unit, report.buckets));
	const unit = $derived(report.unit === 'year' ? 'Jahr' : 'Monat');
	const within = $derived(data.period.within);
	const count = (value: number) => String(value);

	const SECTIONS: Record<SectionId, { title: string; subtitle: string }> = {
		revenue: { title: 'Umsatz', subtitle: 'Bezahlte Rechnungen, abzüglich Gutschriften' },
		expenses: { title: 'Ausgaben', subtitle: 'Betriebsausgaben und Spesen' },
		time: { title: 'Zeit', subtitle: 'Erfasste Stunden' },
		clients: { title: 'Kunden', subtitle: 'Umsatz und Zusammensetzung' },
		pipeline: { title: 'Offerten', subtitle: 'Vom Entwurf zur Zusage' },
		items: { title: 'Artikel', subtitle: 'Positionen bezahlter Rechnungen' }
	};
	const sectionTitles = Object.fromEntries(
		Object.entries(SECTIONS).map(([id, s]) => [id, s.title])
	) as Record<SectionId, string>;

	const sectionStore = createSectionStore(() => localStorage);
	let prefs = $state<SectionPrefs>(DEFAULT_PREFS);
	let editOpen = $state(false);
	// Read after hydration, so server and browser render the same first.
	onMount(() => {
		prefs = sectionStore.read();
	});
	function savePrefs(next: SectionPrefs) {
		prefs = next;
		sectionStore.write(next);
	}

	const search = $derived(page.url.searchParams);
	const periodHref = (key: string) =>
		analyticsHref(search, { zeitraum: key, von: null, bis: null });
	function applyFilter(name: string, value: string) {
		void goto(analyticsHref(search, { [name]: value || null }), {
			keepFocus: true,
			noScroll: true,
			replaceState: true
		});
	}

	let customOpen = $state(false);
	let customFrom = $state('');
	let customTo = $state('');
	const customActive = $derived(data.period.key === CUSTOM_PERIOD);
	const customValid = $derived(customFrom !== '' && customTo !== '' && customFrom <= customTo);
	const customShown = $derived(customOpen || customActive);
	$effect(() => {
		// A shared link or the back button: the fields follow the range in the URL.
		if (customActive) {
			customFrom = data.period.from ?? '';
			customTo = data.period.to ?? '';
		}
	});
	function openCustom() {
		if (!customActive) {
			customFrom = data.period.from ?? `${todayZurich().slice(0, 4)}-01-01`;
			customTo = data.period.to ?? todayZurich();
		}
		customOpen = !customOpen;
	}
	function applyCustom(event: SubmitEvent) {
		event.preventDefault();
		if (!customValid) return;
		void goto(analyticsHref(search, { zeitraum: CUSTOM_PERIOD, von: customFrom, bis: customTo }), {
			keepFocus: true,
			noScroll: true
		});
	}

	const periodButtons = $derived([
		...PERIOD_PRESETS,
		...report.years.map((y) => ({ key: String(y), label: String(y) })),
		{ key: ALL_PERIOD, label: 'Gesamt' }
	]);
	const description = $derived(
		data.period.key === ALL_PERIOD
			? 'Umsatz, Aufwand und Zeit über alle Jahre.'
			: `Umsatz, Aufwand und Zeit ${/^\d{4}$/.test(data.period.key) ? `im Jahr ${data.period.key}` : within}.`
	);
	const invoiceHint = $derived(
		`${kpis.paidInvoices} ${kpis.paidInvoices === 1 ? 'bezahlte Rechnung' : 'bezahlte Rechnungen'}${
			kpis.hasCreditNotes ? ' · abzüglich Gutschriften' : ''
		}`
	);

	const statusSegments = (rows: { status: string; count: number }[]) =>
		rows.map((r) => ({
			label: STATUS_LABELS[r.status] ?? r.status,
			value: r.count,
			color: STATUS_COLORS[r.status] ?? 'var(--muted-foreground)'
		}));
	const categorySegments = $derived(
		report.expenses.byCategory.map((row, i) => ({
			label: EXPENSE_CATEGORY_LABELS[row.category] ?? row.category,
			value: row.value,
			color: segmentColor(i)
		}))
	);
	const plain = (rows: { name: string; value: number }[], limit = 10) =>
		rows.slice(0, limit).map((r) => ({ key: r.name, label: r.name, value: r.value }));
	const topClients = $derived(
		report.revenue.byClient
			.slice(0, 5)
			.map((c) => ({ key: c.id, label: c.name, value: c.value, href: `/kunden/${c.id}` }))
	);
	const projects = $derived(
		report.time.byProject.map((p) => ({
			key: p.id,
			label: p.name,
			value: p.value,
			href: `/zeit/projekte/${p.id}`
		}))
	);
	const funnel = $derived([
		{ key: 'created', label: 'Erstellt', value: report.pipeline.funnel.created },
		{ key: 'sent', label: 'Gesendet', value: report.pipeline.funnel.sent },
		{ key: 'accepted', label: 'Angenommen', value: report.pipeline.funnel.accepted }
	]);
</script>

<svelte:head><title>Analysen – Offertio</title></svelte:head>

<PageHeader title="Analysen" {description}>
	{#snippet actions()}
		<Button variant="outline" size="sm" onclick={() => (editOpen = true)}>
			<Settings2 class="size-4" aria-hidden="true" /> Layout bearbeiten
		</Button>
	{/snippet}
</PageHeader>

<nav
	aria-label="Zeitraum"
	class="-mx-4 -mt-4 mb-4 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
>
	{#each periodButtons as option (option.key)}
		{@const active = option.key === data.period.key}
		<Button
			size="sm"
			class="shrink-0 {active ? '' : 'text-muted-foreground'}"
			variant={active ? 'secondary' : 'ghost'}
			aria-current={active ? 'true' : undefined}
			href={periodHref(option.key)}
			data-sveltekit-preload-data="tap"
			data-sveltekit-noscroll
			data-sveltekit-keepfocus>{option.label}</Button
		>
	{/each}
	<Button
		size="sm"
		class="shrink-0 {customActive ? '' : 'text-muted-foreground'}"
		variant={customActive ? 'secondary' : 'ghost'}
		aria-expanded={customShown}
		onclick={openCustom}>Eigener Zeitraum</Button
	>
</nav>

{#if customShown}
	<form class="mb-4 flex flex-wrap items-end gap-3" onsubmit={applyCustom}>
		<div class="space-y-1.5 max-sm:flex-1">
			<Label for="analyticsFrom">Von</Label>
			<Input id="analyticsFrom" type="date" bind:value={customFrom} />
		</div>
		<div class="space-y-1.5 max-sm:flex-1">
			<Label for="analyticsTo">Bis</Label>
			<Input id="analyticsTo" type="date" bind:value={customTo} />
		</div>
		<Button type="submit" variant="outline" disabled={!customValid}>Anwenden</Button>
	</form>
{/if}

<div class="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
	<StatCard label="Umsatz" value={chf(kpis.revenue)} hint={invoiceHint} />
	<StatCard
		label="Offene Rechnungen"
		value={chf(kpis.outstanding)}
		hint="{kpis.openInvoices} offen, heutiger Stand"
		href="/dokumente"
	/>
	<StatCard
		label="Ausgaben"
		value={chf(kpis.expenses)}
		hint="Ergebnis {chf(kpis.revenue - kpis.expenses)}"
	/>
	<StatCard
		label="Erfasste Zeit"
		value={hours(kpis.minutes)}
		hint={kpis.minutes
			? `${Math.round((kpis.billableMinutes / kpis.minutes) * 100)}% verrechenbar`
			: 'Keine Einträge'}
	/>
	<StatCard
		label="Aktive Projekte"
		value={String(kpis.activeProjects)}
		hint="heutiger Stand"
		href="/zeit/projekte"
	/>
	<StatCard
		label="Annahmequote"
		value={kpis.offers ? `${Math.round((kpis.offersAccepted / kpis.offers) * 100)}%` : '–'}
		hint={kpis.offers
			? `${kpis.offersAccepted} von ${kpis.offers} · ${kpis.offersDeclined} abgelehnt/abgelaufen`
			: 'Keine Offerten'}
	/>
</div>

<div class="mt-8 space-y-8">
	{#each prefs.order as id (id)}
		{@const collapsed = prefs.collapsed.includes(id)}
		{@const ontoggle = () => savePrefs(toggleCollapsed(prefs, id))}
		{#if id === 'revenue'}
			<AnalyticsSection {...SECTIONS.revenue} {collapsed} {ontoggle}>
				{#snippet filter()}
					<NativeSelect
						size="sm"
						aria-label="Nach Kunde filtern"
						value={data.filters.clientId ?? ''}
						onchange={(e) => applyFilter('kunde', e.currentTarget.value)}
					>
						<option value="">Alle Kunden</option>
						{#each report.options.clients as option (option.id)}
							<option value={option.id}>{option.name}</option>
						{/each}
					</NativeSelect>
				{/snippet}
				<ChartCard title="Umsatz pro {unit}">
					<BarChart
						title="Umsatz pro {unit}"
						empty="Kein Umsatz {within}."
						{labels}
						values={report.revenue.byBucket}
						format={chf}
					/>
				</ChartCard>
				<ChartCard title="Top-Kunden">
					<RankedBars rows={topClients} empty="Kein Umsatz {within}." format={chf} />
				</ChartCard>
				<ChartCard title="Umsatz je Artikel">
					<RankedBars
						rows={plain(report.revenue.byItem)}
						empty="Kein Umsatz {within}."
						format={chf}
					/>
				</ChartCard>
				<ChartCard title="Rechnungsstatus">
					<DonutChart
						title="Rechnungsstatus"
						empty="Keine Rechnungen {within}."
						segments={statusSegments(report.revenue.invoiceStatus)}
						format={count}
					/>
				</ChartCard>
				<ChartCard title="Fakturiert und bezahlt" wide>
					<GroupedBars
						title="Fakturiert und bezahlt"
						empty="Keine Rechnungen {within}."
						{labels}
						first={{ name: 'Fakturiert', values: report.revenue.invoiced }}
						second={{ name: 'Bezahlt', values: report.revenue.paid }}
						format={chf}
					/>
				</ChartCard>
			</AnalyticsSection>
		{:else if id === 'expenses'}
			<AnalyticsSection {...SECTIONS.expenses} {collapsed} {ontoggle}>
				{#snippet filter()}
					<NativeSelect
						size="sm"
						aria-label="Nach Kategorie filtern"
						value={data.filters.category ?? ''}
						onchange={(e) => applyFilter('kategorie', e.currentTarget.value)}
					>
						<option value="">Alle Kategorien</option>
						{#each Object.entries(EXPENSE_CATEGORY_LABELS) as [value, name] (value)}
							<option {value}>{name}</option>
						{/each}
					</NativeSelect>
				{/snippet}
				<ChartCard title="Ausgaben pro {unit}">
					<BarChart
						title="Ausgaben pro {unit}"
						empty="Keine Ausgaben {within}."
						{labels}
						values={report.expenses.byBucket}
						format={chf}
					/>
				</ChartCard>
				<ChartCard title="Ausgaben nach Kategorie">
					<DonutChart
						title="Ausgaben nach Kategorie"
						empty="Keine Ausgaben {within}."
						segments={categorySegments}
						format={chf}
					/>
				</ChartCard>
				<ChartCard title="Top-Lieferanten" wide>
					<RankedBars
						rows={plain(report.expenses.topVendors)}
						empty="Keine Ausgaben {within}."
						format={chf}
					/>
				</ChartCard>
			</AnalyticsSection>
		{:else if id === 'time'}
			<AnalyticsSection {...SECTIONS.time} {collapsed} {ontoggle}>
				{#snippet filter()}
					<NativeSelect
						size="sm"
						aria-label="Nach Projekt filtern"
						value={data.filters.projectId ?? ''}
						onchange={(e) => applyFilter('projekt', e.currentTarget.value)}
					>
						<option value="">Alle Projekte</option>
						{#each report.options.projects as option (option.id)}
							<option value={option.id}>{option.name}</option>
						{/each}
					</NativeSelect>
				{/snippet}
				<ChartCard title="Stunden pro {unit}">
					<BarChart
						title="Stunden pro {unit}"
						empty="Keine Zeiteinträge {within}."
						{labels}
						values={report.time.byBucket}
						format={hours}
					/>
				</ChartCard>
				<ChartCard title="Stunden nach Projekt">
					<RankedBars rows={projects} empty="Keine Zeiteinträge {within}." format={hours} />
				</ChartCard>
			</AnalyticsSection>
		{:else if id === 'clients'}
			<AnalyticsSection {...SECTIONS.clients} {collapsed} {ontoggle}>
				<ChartCard title="Umsatz je Kunde">
					<RankedBars
						rows={report.clients.byRevenue.slice(0, 10).map((c) => ({
							key: c.id,
							label: c.name,
							value: c.value,
							href: `/kunden/${c.id}`
						}))}
						empty="Kein Umsatz {within}."
						format={chf}
					/>
				</ChartCard>
				<ChartCard title="Kundentyp">
					<DonutChart
						title="Kundentyp"
						empty="Noch keine Kunden."
						segments={[
							{ label: 'Firmen', value: report.clients.companies, color: segmentColor(0) },
							{ label: 'Privatpersonen', value: report.clients.individuals, color: segmentColor(1) }
						]}
						format={count}
					/>
				</ChartCard>
			</AnalyticsSection>
		{:else if id === 'pipeline'}
			<AnalyticsSection {...SECTIONS.pipeline} {collapsed} {ontoggle}>
				<ChartCard title="Vom Entwurf zur Zusage">
					<RankedBars
						rows={report.pipeline.funnel.created > 0 ? funnel : []}
						empty="Keine Offerten {within}."
						format={count}
						centered
					/>
				</ChartCard>
				<ChartCard title="Offertenstatus">
					<DonutChart
						title="Offertenstatus"
						empty="Keine Offerten {within}."
						segments={statusSegments(report.pipeline.offerStatus)}
						format={count}
					/>
				</ChartCard>
			</AnalyticsSection>
		{:else if id === 'items'}
			<AnalyticsSection {...SECTIONS.items} {collapsed} {ontoggle}>
				<ChartCard title="Umsatz je Artikel">
					<Treemap
						title="Umsatz je Artikel"
						empty="Kein Umsatz {within}."
						rows={report.items.revenue}
						format={chf}
					/>
				</ChartCard>
				<ChartCard title="Meistverwendete Artikel">
					<RankedBars
						rows={plain(report.items.usage)}
						empty="Kein Umsatz {within}."
						format={quantity}
					/>
				</ChartCard>
				<ChartCard title="Produkte und Dienstleistungen" wide>
					<DonutChart
						title="Produkte und Dienstleistungen"
						empty="Keine Artikel aus dem Katalog {within}."
						segments={[
							{ label: 'Produkte', value: report.items.product, color: segmentColor(0) },
							{ label: 'Dienstleistungen', value: report.items.service, color: segmentColor(2) }
						]}
						format={chf}
					/>
				</ChartCard>
			</AnalyticsSection>
		{/if}
	{/each}
</div>

<SectionOrderDialog
	bind:open={editOpen}
	order={prefs.order}
	titles={sectionTitles}
	onsave={(order) => savePrefs({ ...prefs, order })}
/>
