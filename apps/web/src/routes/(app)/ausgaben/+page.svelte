<script lang="ts">
	import { onMount } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import type { Expense } from '$lib/api/types';
	import { chf, date, EXPENSE_CATEGORY_LABELS, RECURRENCE_LABELS } from '$lib/format';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import Fab from '$lib/components/layout/Fab.svelte';
	import ExpenseDialog from '$lib/components/expenses/ExpenseDialog.svelte';
	import ExpenseYearStats from '$lib/components/expenses/ExpenseYearStats.svelte';
	import QuickExpenseDialog from '$lib/components/expenses/QuickExpenseDialog.svelte';
	import {
		NARROW_QUERY,
		RECURRING_EXPANDED_KEY,
		YEAR_STATS_EXPANDED_KEY,
		expensesHref,
		readExpanded,
		writeExpanded
	} from '$lib/expenses/page-state';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import { Input } from '$lib/components/ui/input';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Table from '$lib/components/ui/table';
	import { ChevronLeft, ChevronRight, Pause, Play, Plus, Repeat, Trash2 } from '@lucide/svelte';
	import { rowLink } from '$lib/row-link';

	let { data } = $props();
	let dialogOpen = $state(false);
	// Looked up by id so the dialog sees fresh data after a receipt upload.
	let editingId = $state<string | null>(null);
	let recurringDefault = $state(false);
	let query = $state('');
	let category = $state('all');
	let quickOpen = $state(false);
	let templateQuery = $state('');
	let templateCategory = $state('all');
	// null until a search has answered; then the list spans all months instead of this one.
	let results = $state<Expense[] | null>(null);
	let statsExpanded = $state(true);
	let recurringExpanded = $state(true);
	const source = $derived(results ?? data.expenses);
	const editing = $derived([...source, ...data.recurring].find((e) => e.id === editingId) ?? null);

	onMount(() => {
		const narrow = window.matchMedia(NARROW_QUERY).matches;
		statsExpanded = readExpanded(localStorage, YEAR_STATS_EXPANDED_KEY, narrow);
		recurringExpanded = readExpanded(localStorage, RECURRING_EXPANDED_KEY, narrow);
	});
	function toggleStats() {
		statsExpanded = !statsExpanded;
		writeExpanded(localStorage, YEAR_STATS_EXPANDED_KEY, statsExpanded);
	}
	function toggleRecurring() {
		recurringExpanded = !recurringExpanded;
		writeExpanded(localStorage, RECURRING_EXPANDED_KEY, recurringExpanded);
	}

	// Searching asks the API, so older months are found too; a save reloads `data` and searches again.
	let searchTicket = 0;
	$effect(() => {
		const q = query.trim();
		void data.expenses;
		const ticket = ++searchTicket;
		if (!q) {
			results = null;
			return;
		}
		const timer = setTimeout(async () => {
			try {
				const found = await api.get<Expense[]>(`/expenses?q=${encodeURIComponent(q)}`);
				if (ticket === searchTicket) results = found;
			} catch (e) {
				if (ticket !== searchTicket) return;
				results = null;
				toast.error(e instanceof ApiError ? e.userMessage : 'Suche fehlgeschlagen');
			}
		}, 250);
		return () => clearTimeout(timer);
	});

	const projectName = $derived(new Map(data.projects.map((p) => [p.id, p.name])));
	const total = $derived(source.reduce((s, e) => s + e.amount, 0));
	const vatTotal = $derived(source.reduce((s, e) => s + (e.vatAmount ?? 0), 0));
	const byCategory = $derived.by(() => {
		const sums = new Map<string, number>();
		for (const e of source) sums.set(e.category, (sums.get(e.category) ?? 0) + e.amount);
		return [...sums.entries()].sort((a, b) => b[1] - a[1]);
	});
	// A category that does not occur in the newly chosen month falls back to all.
	const activeCategory = $derived(byCategory.some(([c]) => c === category) ? category : 'all');
	const sorted = $derived(
		[...source]
			.filter((e) => {
				if (activeCategory !== 'all' && e.category !== activeCategory) return false;
				const q = query.trim().toLowerCase();
				return !q || e.vendor.toLowerCase().includes(q) || e.description.toLowerCase().includes(q);
			})
			.sort((a, b) => b.date.localeCompare(a.date))
	);
	const templateCategories = $derived(
		[...new Set(data.recurring.map((t) => t.category))].sort((a, b) =>
			(EXPENSE_CATEGORY_LABELS[a] ?? a).localeCompare(EXPENSE_CATEGORY_LABELS[b] ?? b, 'de')
		)
	);
	const activeTemplateCategory = $derived(
		templateCategories.includes(templateCategory) ? templateCategory : 'all'
	);
	const visibleTemplates = $derived(
		data.overview.templates.filter(({ expense }) => {
			if (activeTemplateCategory !== 'all' && expense.category !== activeTemplateCategory)
				return false;
			const q = templateQuery.trim().toLowerCase();
			return (
				!q ||
				expense.vendor.toLowerCase().includes(q) ||
				expense.description.toLowerCase().includes(q)
			);
		})
	);

	function openNew(recurring = false) {
		editingId = null;
		recurringDefault = recurring;
		dialogOpen = true;
	}
	function openEdit(expense: Expense) {
		editingId = expense.id;
		recurringDefault = false;
		dialogOpen = true;
	}
	function resetFilters() {
		query = '';
		category = 'all';
	}
	const recurrenceText = (t: Expense) =>
		`${RECURRENCE_LABELS[t.recurrenceInterval ?? ''] ?? ''} ab ${date(t.date)}${
			t.recurrenceEndDate ? ` bis ${date(t.recurrenceEndDate)}` : ''
		}`;
	async function call(action: () => Promise<unknown>, success?: string) {
		try {
			await action();
			if (success) toast.success(success);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Aktion fehlgeschlagen');
		}
	}
	async function remove(expense: Expense) {
		const ok = await confirmDialog({
			title: 'Ausgabe in den Papierkorb verschieben?',
			description: `${expense.vendor}, ${chf(expense.amount)}`,
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		await call(() => api.delete(`/expenses/${expense.id}`), 'In den Papierkorb verschoben');
	}
</script>

<svelte:head><title>Ausgaben – Offertio</title></svelte:head>

{#snippet trashButton(expense: Expense)}
	<Button
		size="xs"
		variant="ghost"
		class="text-destructive hover:text-destructive max-sm:size-8 max-sm:px-0"
		aria-label="{expense.vendor} löschen"
		onclick={() => remove(expense)}
	>
		<Trash2 class="size-4 sm:hidden" aria-hidden="true" /><span class="hidden sm:inline"
			>Löschen</span
		>
	</Button>
{/snippet}

<PageHeader title="Ausgaben" description="Spesen und Betriebsausgaben, auch wiederkehrend.">
	{#snippet actions()}
		<Button onclick={() => openNew()}
			><Plus class="size-4" aria-hidden="true" /> Neue Ausgabe</Button
		>
	{/snippet}
</PageHeader>

<section class="mb-6">
	<button
		type="button"
		class="mb-2 flex items-center gap-1.5 text-left text-sm font-medium"
		aria-expanded={statsExpanded}
		onclick={toggleStats}
	>
		<ChevronRight
			class="size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none {statsExpanded
				? 'rotate-90'
				: ''}"
			aria-hidden="true"
		/>
		Jahresstatistik
	</button>
	{#if statsExpanded}
		<ExpenseYearStats overview={data.overview} monat={data.monat} currentYear={data.currentYear} />
	{/if}
</section>

<div class="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
	{#if results}
		<h2 class="font-semibold">Suche in allen Monaten</h2>
	{:else}
		<div class="flex items-center gap-1">
			<Button
				size="icon-sm"
				variant="ghost"
				href={expensesHref({ monat: data.month.previous, jahr: data.overview.year })}
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
				aria-label="Vorheriger Monat"><ChevronLeft class="size-4" aria-hidden="true" /></Button
			>
			<h2 class="min-w-36 text-center font-semibold">{data.month.label}</h2>
			<Button
				size="icon-sm"
				variant="ghost"
				href={expensesHref({ monat: data.month.next, jahr: data.overview.year })}
				data-sveltekit-noscroll
				data-sveltekit-keepfocus
				aria-label="Nächster Monat"><ChevronRight class="size-4" aria-hidden="true" /></Button
			>
		</div>
	{/if}
	<p class="text-sm text-muted-foreground tabular-nums">
		<span class="font-semibold text-foreground">{chf(total)}</span> total · {source.length === 1
			? '1 Ausgabe'
			: `${source.length} Ausgaben`}{vatTotal > 0 ? ` · ${chf(vatTotal)} Vorsteuer` : ''}
	</p>
</div>

<div class="mb-4 space-y-2">
	<Input
		type="search"
		class="w-full sm:max-w-xs"
		placeholder="Lieferant oder Beschreibung"
		bind:value={query}
		aria-label="Ausgaben in allen Monaten suchen"
	/>
	{#if source.length > 0}
		<div
			class="-mx-4 -my-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
			role="group"
			aria-label="Nach Kategorie filtern"
		>
			<Button
				size="sm"
				class="shrink-0 {activeCategory === 'all' ? '' : 'text-muted-foreground'}"
				variant={activeCategory === 'all' ? 'secondary' : 'ghost'}
				aria-pressed={activeCategory === 'all'}
				onclick={() => (category = 'all')}
			>
				Alle
				<span class="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums"
					>{chf(total)}</span
				>
			</Button>
			{#each byCategory as [value, sum] (value)}
				<Button
					size="sm"
					class="shrink-0 {activeCategory === value ? '' : 'text-muted-foreground'}"
					variant={activeCategory === value ? 'secondary' : 'ghost'}
					aria-pressed={activeCategory === value}
					onclick={() => (category = value)}
				>
					{EXPENSE_CATEGORY_LABELS[value] ?? value}
					<span class="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums"
						>{chf(sum)}</span
					>
				</Button>
			{/each}
		</div>
	{/if}
</div>

{#if source.length === 0 && !query.trim()}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Keine Ausgaben im {data.month.label}</p>
		<p class="mt-1 text-sm text-muted-foreground">Erfasse eine Ausgabe oder wechsle den Monat.</p>
		<Button class="mt-4" variant="outline" onclick={() => openNew()}>Ausgabe erfassen</Button>
	</div>
{:else if sorted.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">Keine Treffer</p>
		<p class="mt-1 text-sm text-muted-foreground">Passe Suche oder Filter an.</p>
		<Button class="mt-4" variant="outline" size="sm" onclick={resetFilters}
			>Filter zurücksetzen</Button
		>
	</div>
{:else}
	<div
		class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
	>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="hidden sm:table-cell">Datum</Table.Head>
					<Table.Head class="w-full max-w-0">Lieferant</Table.Head>
					<Table.Head class="hidden sm:table-cell">Kategorie</Table.Head>
					<Table.Head class="text-right">Betrag</Table.Head>
					<Table.Head class="w-px"><span class="sr-only">Aktionen</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each sorted as expense (expense.id)}
					{@const project = expense.projectId ? projectName.get(expense.projectId) : null}
					<Table.Row class="cursor-pointer" onclick={rowLink(expense.id, () => openEdit(expense))}>
						<Table.Cell class="hidden tabular-nums sm:table-cell">{date(expense.date)}</Table.Cell>
						<Table.Cell class="w-full max-w-0">
							<div class="flex min-w-0 items-center gap-1.5">
								<button
									type="button"
									class="block max-w-full truncate text-left font-medium hover:underline focus-visible:underline"
									aria-label="{expense.vendor} bearbeiten"
									onclick={() => openEdit(expense)}>{expense.vendor}</button
								>
								{#if expense.parentExpenseId}
									<Repeat class="size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
									<span class="sr-only">wiederkehrend</span>
								{/if}
							</div>
							<p class="truncate text-xs text-muted-foreground">
								<span class="sm:hidden">{`${date(expense.date)} · `}</span>{[
									expense.description,
									project
								]
									.filter(Boolean)
									.join(' · ')}
							</p>
						</Table.Cell>
						<Table.Cell class="hidden sm:table-cell"
							>{EXPENSE_CATEGORY_LABELS[expense.category] ?? expense.category}</Table.Cell
						>
						<Table.Cell class="text-right tabular-nums">{chf(expense.amount)}</Table.Cell>
						<Table.Cell class="text-right">{@render trashButton(expense)}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}

<section class="mt-8">
	<div class="mb-2 flex items-start justify-between gap-2">
		<div class="min-w-0">
			<button
				type="button"
				class="flex items-center gap-1.5 text-left text-sm font-medium"
				aria-expanded={recurringExpanded}
				onclick={toggleRecurring}
			>
				<ChevronRight
					class="size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none {recurringExpanded
						? 'rotate-90'
						: ''}"
					aria-hidden="true"
				/>
				Wiederkehrende Ausgaben
			</button>
			{#if data.recurring.length > 0}
				<p class="ml-5.5 text-xs text-muted-foreground tabular-nums">
					{data.overview.activeTemplates} aktiv · {chf(data.overview.monthlyRecurring)} pro Monat
				</p>
			{/if}
		</div>
		<Button variant="ghost" size="sm" class="shrink-0" onclick={() => openNew(true)}>
			<Plus class="size-3.5" aria-hidden="true" /> Hinzufügen
		</Button>
	</div>
	{#if recurringExpanded && data.recurring.length > 0}
		<div class="mb-2 flex flex-col gap-2 sm:flex-row">
			<Input
				type="search"
				class="w-full sm:max-w-xs"
				placeholder="Lieferant oder Beschreibung"
				bind:value={templateQuery}
				aria-label="Vorlagen suchen"
			/>
			<NativeSelect
				class="w-full sm:w-48"
				bind:value={templateCategory}
				aria-label="Vorlagen nach Kategorie filtern"
			>
				<option value="all">Alle Kategorien</option>
				{#each templateCategories as value (value)}<option {value}
						>{EXPENSE_CATEGORY_LABELS[value] ?? value}</option
					>{/each}
			</NativeSelect>
		</div>
		{#if visibleTemplates.length === 0}
			<p
				class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-8 text-center text-sm text-muted-foreground"
			>
				Keine Treffer. Passe Suche oder Kategorie an.
			</p>
		{:else}
			<div
				class="surface-card overflow-hidden rounded-2xl border border-border/80 bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]"
			>
				<Table.Root>
					<Table.Header>
						<Table.Row>
							<Table.Head class="w-full max-w-0">Lieferant</Table.Head>
							<Table.Head class="hidden sm:table-cell">Intervall</Table.Head>
							<Table.Head class="hidden md:table-cell">Nächste</Table.Head>
							<Table.Head class="text-right">Betrag</Table.Head>
							<Table.Head class="w-px"><span class="sr-only">Aktionen</span></Table.Head>
						</Table.Row>
					</Table.Header>
					<Table.Body>
						{#each visibleTemplates as { expense: template, monthlyEquivalent, nextDue } (template.id)}
							{@const pauseLabel = template.isPaused ? 'Fortsetzen' : 'Pausieren'}
							<Table.Row
								class="cursor-pointer {template.isPaused ? 'opacity-60' : ''}"
								onclick={rowLink(template.id, () => openEdit(template))}
							>
								<Table.Cell class="w-full max-w-0">
									<div class="flex min-w-0 items-center gap-2">
										<button
											type="button"
											class="block max-w-full truncate text-left font-medium hover:underline focus-visible:underline"
											aria-label="{template.vendor} bearbeiten"
											onclick={() => openEdit(template)}>{template.vendor}</button
										>
										{#if template.isPaused}<Badge variant="outline">Pausiert</Badge>{/if}
									</div>
									<p class="truncate text-xs text-muted-foreground">
										{template.description}
									</p>
									<p class="truncate text-xs text-muted-foreground sm:hidden">
										{recurrenceText(template)}
									</p>
									{#if nextDue}
										<p class="truncate text-xs text-muted-foreground md:hidden">
											Nächste: {date(nextDue)}
										</p>
									{/if}
								</Table.Cell>
								<Table.Cell class="hidden sm:table-cell">{recurrenceText(template)}</Table.Cell>
								<Table.Cell class="hidden tabular-nums md:table-cell"
									>{nextDue ? date(nextDue) : '–'}</Table.Cell
								>
								<Table.Cell class="text-right tabular-nums">
									{chf(template.amount)}
									{#if template.recurrenceInterval !== 'monthly'}
										<p class="text-xs whitespace-nowrap text-muted-foreground">
											≈ {chf(monthlyEquivalent)} / Mt.
										</p>
									{/if}
								</Table.Cell>
								<Table.Cell>
									<div class="flex justify-end gap-1">
										<Button
											size="xs"
											variant="ghost"
											class="max-sm:size-8 max-sm:px-0"
											aria-label="{template.vendor} {pauseLabel.toLowerCase()}"
											onclick={() =>
												call(
													async () => {
														await api.patch(`/expenses/${template.id}`, {
															isPaused: !template.isPaused
														});
														// Resuming books the paused periods right away, not tomorrow.
														if (template.isPaused)
															await api.post('/maintenance/sweep', {}).catch(() => undefined);
													},
													template.isPaused ? 'Fortgesetzt' : 'Pausiert'
												)}
										>
											{#if template.isPaused}<Play
													class="size-4 sm:hidden"
													aria-hidden="true"
												/>{:else}<Pause class="size-4 sm:hidden" aria-hidden="true" />{/if}
											<span class="hidden sm:inline">{pauseLabel}</span>
										</Button>
										{@render trashButton(template)}
									</div>
								</Table.Cell>
							</Table.Row>
						{/each}
					</Table.Body>
				</Table.Root>
			</div>
		{/if}
	{/if}
</section>

<Fab label="Ausgabe schnell erfassen" onclick={() => (quickOpen = true)} />

<QuickExpenseDialog bind:open={quickOpen} />

<ExpenseDialog
	bind:open={dialogOpen}
	expense={editing}
	projects={data.projects}
	{recurringDefault}
/>
