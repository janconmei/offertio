<script lang="ts">
	import {
		chf,
		date,
		displayStatus,
		documentLabel,
		hours,
		STATUS_LABELS,
		STATUS_VARIANT,
		greetingFor
	} from '$lib/format';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import StatCard from '$lib/components/layout/StatCard.svelte';
	import SetupChecklist from '$lib/components/setup/SetupChecklist.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import { ArrowRight, BarChart3, Clock } from '@lucide/svelte';
	import { revenueEntries } from '$lib/revenue';
	import { clientKpis, inactiveClients, relativeDate } from '$lib/clients/kpis';

	let { data } = $props();

	const clientName = $derived(new Map(data.clients.map((c) => [c.id, c.name])));
	const documents = $derived(
		// Archived pipelines leave the work lists; revenue below still counts them.
		data.pipelines
			.filter((p) => p.pipeline.archivedAt === null)
			.flatMap((p) =>
				p.documents.map((d) => ({
					...d,
					pipelineTitle: p.pipeline.title,
					clientId: p.pipeline.clientId
				}))
			)
	);
	const openInvoices = $derived(
		documents.filter(
			(d) => d.type === 'invoice' && (d.status === 'sent' || d.status === 'partially_paid')
		)
	);
	const outstandingOf = (d: { id: string; total: number }) =>
		d.total - (data.paidByInvoice[d.id] ?? 0);
	const outstanding = $derived(openInvoices.reduce((s, d) => s + outstandingOf(d), 0));
	const overdue = $derived(openInvoices.filter((d) => displayStatus(d, data.today) === 'overdue'));
	const overdueOutstanding = $derived(overdue.reduce((s, d) => s + outstandingOf(d), 0));
	const openOffers = $derived(
		documents.filter((d) => d.type === 'offer' && displayStatus(d, data.today) === 'sent')
	);
	const year = $derived(data.today.slice(0, 4));
	const revenueYear = $derived(
		revenueEntries(data.pipelines, data.payments)
			.filter((e) => e.date.startsWith(year))
			.reduce((sum, e) => sum + e.amount, 0)
	);
	const minutesMonth = $derived(data.entries.reduce((s, e) => s + e.durationMinutes, 0));
	const expensesMonth = $derived(data.expenses.reduce((s, e) => s + e.amount, 0));
	const recent = $derived(
		[...documents].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6)
	);
	const attention = $derived(overdue.length + openOffers.length);
	const silentClients = $derived(
		inactiveClients(data.clients, clientKpis(data.pipelines, data.payments))
	);
	const greeting = $derived.by(() => {
		const word = greetingFor();
		return data.firstName ? `${word}, ${data.firstName}` : word;
	});
	const todayLabel = $derived(
		new Intl.DateTimeFormat('de-CH', {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			year: 'numeric',
			timeZone: 'Europe/Zurich'
		}).format(new Date(`${data.today}T12:00:00Z`))
	);
	const timerStart = $derived(
		data.running.timer
			? new Date(data.running.timer.startedAt).toLocaleTimeString('de-CH', {
					hour: '2-digit',
					minute: '2-digit',
					timeZone: 'Europe/Zurich'
				})
			: ''
	);
</script>

<svelte:head><title>Dashboard – Offertio</title></svelte:head>

<PageHeader title={greeting} description={todayLabel}>
	{#snippet actions()}
		<Button href="/dokumente/neu?typ=offer" variant="outline">Neue Offerte</Button>
		<Button href="/dokumente/neu?typ=invoice">Neue Rechnung</Button>
	{/snippet}
</PageHeader>

{#if !data.setup.complete && data.setup.canEdit}
	<SetupChecklist progress={data.setup} />
{/if}

{#if data.running.timer}
	<a
		href="/zeit"
		class="mb-6 flex items-center gap-3 rounded-2xl border border-info/40 bg-info/10 px-4 py-3 text-sm transition-colors hover:bg-info/15"
	>
		<Clock class="size-4 shrink-0 text-info-ink" aria-hidden="true" />
		<span class="shrink-0"
			>Timer läuft seit <span class="font-medium tabular-nums">{timerStart}</span></span
		>
		{#if data.running.timer.description}
			<span class="truncate text-muted-foreground">· {data.running.timer.description}</span>
		{/if}
		<span class="ml-auto shrink-0 text-muted-foreground">Zur Zeiterfassung</span>
	</a>
{/if}

<div class="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
	<StatCard label="Offene Rechnungen" value={chf(outstanding)} href="/dokumente">
		{#snippet hint()}
			{openInvoices.length} offen{#if overdue.length}{' · '}<span
					class="font-medium text-destructive-ink"
					>{overdue.length} überfällig,
					<span class="whitespace-nowrap">{chf(overdueOutstanding)}</span></span
				>{/if}
		{/snippet}
	</StatCard>
	<StatCard
		label="Offene Offerten"
		value={chf(openOffers.reduce((s, d) => s + d.total, 0))}
		hint="{openOffers.length} versendet"
		href="/dokumente"
	/>
	<StatCard
		label="Umsatz {year}"
		value={chf(revenueYear)}
		hint="bezahlt, abzüglich Gutschriften"
		href="/analysen"
		preload="tap"
	/>
	<StatCard label="Zeit diesen Monat" value={hours(minutesMonth)} href="/zeit">
		{#snippet hint()}
			{data.month.label} · <span class="whitespace-nowrap">{chf(expensesMonth)}</span> Ausgaben
		{/snippet}
	</StatCard>
</div>

<a
	href="/analysen"
	data-sveltekit-preload-data="tap"
	class="surface-card mt-4 flex items-center gap-3 rounded-2xl border border-border/80 bg-card px-4 py-3 text-sm transition-colors outline-none hover:bg-[color-mix(in_oklch,var(--card),var(--foreground)_4%)] focus-visible:ring-3 focus-visible:ring-ring/50"
>
	<BarChart3 class="size-4 shrink-0 text-primary" aria-hidden="true" />
	<span class="min-w-0">
		<span class="block font-medium">Alle Analysen anzeigen</span>
		<span class="block truncate text-xs text-muted-foreground"
			>Umsatztrends, Ausgaben, Zeiterfassung und mehr</span
		>
	</span>
	<ArrowRight class="ml-auto size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
</a>

<div class="mt-6 grid gap-6 lg:grid-cols-3">
	<div class="space-y-6 lg:order-2">
		{#if documents.length > 0}
			<Card.Root>
				<Card.Header>
					<Card.Title class="flex items-center gap-2">
						Handlungsbedarf
						{#if attention > 0}<Badge variant="destructive">{attention}</Badge>{/if}
					</Card.Title>
				</Card.Header>
				<Card.Content>
					{#if attention === 0}
						<p class="text-sm text-muted-foreground">Nichts offen. Gut so.</p>
					{:else}
						<ul class="space-y-3 text-sm">
							{#each overdue as doc (doc.id)}
								<li>
									<a
										href="/dokumente/{doc.pipelineId}"
										class="block truncate font-medium hover:underline focus-visible:underline"
										>{documentLabel(doc)}</a
									>
									<p class="truncate text-xs text-muted-foreground">
										{clientName.get(doc.clientId) ?? ''}
									</p>
									<div class="flex items-baseline justify-between gap-3">
										<span class="text-xs whitespace-nowrap text-destructive-ink"
											>überfällig seit {date(doc.type === 'invoice' ? doc.dueDate : '')}</span
										>
										<span class="shrink-0 tabular-nums">{chf(outstandingOf(doc))}</span>
									</div>
								</li>
							{/each}
							{#each openOffers as doc (doc.id)}
								<li>
									<a
										href="/dokumente/{doc.pipelineId}"
										class="block truncate font-medium hover:underline focus-visible:underline"
										>{documentLabel(doc)}</a
									>
									<p class="truncate text-xs text-muted-foreground">
										{clientName.get(doc.clientId) ?? ''} · wartet auf Antwort
									</p>
									<div class="flex items-baseline justify-between gap-3">
										<span class="text-xs whitespace-nowrap text-muted-foreground"
											>gültig bis {date(doc.type === 'offer' ? doc.validUntil : '')}</span
										>
										<span class="shrink-0 tabular-nums">{chf(doc.total)}</span>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				</Card.Content>
			</Card.Root>
		{/if}

		{#if silentClients.length > 0}
			<Card.Root>
				<Card.Header>
					<Card.Title>Kunden ohne Kontakt</Card.Title>
					<Card.Action class="-my-1 -mr-3">
						<Button size="sm" variant="ghost" href="/kunden">Alle anzeigen</Button>
					</Card.Action>
				</Card.Header>
				<Card.Content>
					<ul class="space-y-3 text-sm">
						{#each silentClients as { client, lastActivity, state } (client.id)}
							<li class="flex items-baseline justify-between gap-3">
								<div class="min-w-0">
									<a
										href="/kunden/{client.id}"
										class="block truncate font-medium hover:underline focus-visible:underline"
										>{client.name}</a
									>
									<p class="truncate text-xs text-muted-foreground">{client.city}</p>
								</div>
								<span
									class="shrink-0 text-xs whitespace-nowrap {state === 'warning'
										? 'text-warning-ink'
										: 'text-destructive-ink'}">{relativeDate(lastActivity)}</span
								>
							</li>
						{/each}
					</ul>
				</Card.Content>
			</Card.Root>
		{/if}

		<Card.Root>
			<Card.Header><Card.Title>Schnellaktionen</Card.Title></Card.Header>
			<Card.Content class="flex flex-wrap gap-2">
				<Button size="sm" variant="outline" href="/zeit">Zeit erfassen</Button>
				<Button size="sm" variant="outline" href="/ausgaben">Ausgabe erfassen</Button>
				<Button size="sm" variant="outline" href="/kunden/neu">Neuer Kunde</Button>
			</Card.Content>
		</Card.Root>
	</div>

	<Card.Root class="lg:order-1 lg:col-span-2">
		<Card.Header>
			<Card.Title>Zuletzt bearbeitet</Card.Title>
			{#if recent.length > 0}
				<Card.Action class="-my-1 -mr-3">
					<Button size="sm" variant="ghost" href="/dokumente">Alle anzeigen</Button>
				</Card.Action>
			{/if}
		</Card.Header>
		<Card.Content>
			{#if recent.length === 0}
				<div class="rounded-xl border border-dashed border-border px-6 py-8 text-center">
					<p class="font-medium">Noch keine Dokumente</p>
					<p class="mt-1 text-sm text-muted-foreground">
						Erstelle deine erste Offerte oder Rechnung.
					</p>
					<Button class="mt-4" variant="outline" href="/dokumente/neu">Neues Dokument</Button>
				</div>
			{:else}
				<ul class="divide-y divide-border text-sm">
					{#each recent as doc (doc.id)}
						{@const status = displayStatus(doc, data.today)}
						<li>
							<a
								href="/dokumente/{doc.pipelineId}"
								class="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/50"
							>
								<div class="min-w-0 flex-1">
									<p class="font-medium">{documentLabel(doc)}</p>
									<p class="truncate text-xs text-muted-foreground">
										{clientName.get(doc.clientId) ?? ''} · {doc.pipelineTitle}
									</p>
								</div>
								<div
									class="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3"
								>
									<span class="tabular-nums">{chf(doc.total)}</span>
									<Badge variant={STATUS_VARIANT[status] ?? 'outline'}
										>{STATUS_LABELS[status] ?? status}</Badge
									>
								</div>
							</a>
						</li>
					{/each}
				</ul>
			{/if}
		</Card.Content>
	</Card.Root>
</div>
