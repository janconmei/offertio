<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { DocumentWithLines, Project, TimeEntry } from '$lib/api/types';
	import { budgetUsage, openEntries, timeValue } from '$lib/documents/time-import';
	import { chf, date, hours, parseChf, rappenToInput } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Table from '$lib/components/ui/table';
	import * as Dialog from '$lib/components/ui/dialog';
	import { TriangleAlert } from '@lucide/svelte';

	let {
		open = $bindable(false),
		documentId,
		projects,
		onimported
	}: {
		open?: boolean;
		documentId: string;
		projects: Project[];
		onimported: (result: DocumentWithLines) => void;
	} = $props();

	let projectId = $state(untrack(() => projects[0]?.id ?? ''));
	/** Everything recorded on the project: the budget counts billed time too. */
	let all = $state<TimeEntry[]>([]);
	let from = $state('');
	let to = $state('');
	let selected = $state<Set<string>>(new Set());
	let grouping = $state<'single' | 'by_task' | 'by_date'>('by_task');
	let hourlyRate = $state('');
	let loading = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const project = $derived(projects.find((p) => p.id === projectId) ?? null);
	const entries = $derived(openEntries(all, { from, to }));
	const totalMinutes = $derived(
		entries.filter((e) => selected.has(e.id)).reduce((sum, e) => sum + e.durationMinutes, 0)
	);
	const openMinutes = $derived(openEntries(all, {}).reduce((sum, e) => sum + e.durationMinutes, 0));
	const rate = $derived(parseChf(hourlyRate) ?? project?.hourlyRate ?? 0);
	const budget = $derived(budgetUsage(project?.budgetHours ?? null, all));

	function selectAllInRange() {
		selected = new Set(entries.map((e) => e.id));
	}

	async function loadEntries() {
		if (!projectId) return;
		loading = true;
		try {
			all = await api.get<TimeEntry[]>(`/time-entries?projectId=${projectId}`);
			selectAllInRange();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Laden fehlgeschlagen.';
		} finally {
			loading = false;
		}
	}

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			error = null;
			from = to = '';
			hourlyRate = project ? rappenToInput(project.hourlyRate) : '';
			void loadEntries();
		});
	});

	function toggle(id: string) {
		const next = new Set(selected);
		if (next.has(id)) next.delete(id);
		else next.add(id);
		selected = next;
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (selected.size === 0) {
			error = 'Bitte mindestens einen Eintrag wählen.';
			return;
		}
		const rateOverride = parseChf(hourlyRate);
		busy = true;
		error = null;
		try {
			const result = await api.post<DocumentWithLines>(`/documents/${documentId}/time-entries`, {
				entryIds: [...selected],
				grouping,
				...(rateOverride !== null && rateOverride >= 0 ? { hourlyRate: rateOverride } : {})
			});
			toast.success(`${selected.size} Zeiteinträge übernommen`);
			open = false;
			onimported(result);
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Import fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-2xl">
		<Dialog.Header>
			<Dialog.Title>Zeit importieren</Dialog.Title>
			<Dialog.Description
				>Verrechenbare, noch nicht verrechnete Einträge des Projekts werden als Positionen
				übernommen.</Dialog.Description
			>
		</Dialog.Header>
		<form class="space-y-4" onsubmit={submit}>
			<div class="grid gap-3 sm:grid-cols-3">
				<div class="space-y-1.5">
					<Label for="tiProject">Projekt</Label>
					<NativeSelect
						id="tiProject"
						bind:value={projectId}
						onchange={(e) => {
							projectId = e.currentTarget.value;
							hourlyRate = project ? rappenToInput(project.hourlyRate) : '';
							void loadEntries();
						}}
					>
						{#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
					</NativeSelect>
				</div>
				<div class="space-y-1.5">
					<Label for="tiGrouping">Gruppierung</Label>
					<NativeSelect id="tiGrouping" bind:value={grouping}>
						<option value="by_task">Pro Aufgabe</option>
						<option value="by_date">Pro Tag</option>
						<option value="single">Eine Position</option>
					</NativeSelect>
				</div>
				<div class="space-y-1.5">
					<Label for="tiRate">Stundensatz (CHF)</Label><Input
						id="tiRate"
						inputmode="decimal"
						autocomplete="off"
						class="text-right tabular-nums"
						bind:value={hourlyRate}
					/>
				</div>
				<div class="col-span-full grid grid-cols-2 gap-3">
					<div class="space-y-1.5">
						<Label for="tiFrom">Von</Label><Input
							id="tiFrom"
							type="date"
							bind:value={from}
							oninput={selectAllInRange}
						/>
					</div>
					<div class="space-y-1.5">
						<Label for="tiTo">Bis</Label><Input
							id="tiTo"
							type="date"
							bind:value={to}
							oninput={selectAllInRange}
						/>
					</div>
				</div>
			</div>

			{#if project && !loading}
				<p class="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
					<span>Offen: {hours(openMinutes)} · {chf(timeValue(openMinutes, rate))}</span>
					{#if budget}
						<span
							class="inline-flex items-center gap-1 {budget.level === 'danger'
								? 'text-destructive-ink'
								: budget.level === 'warning'
									? 'text-warning-ink'
									: ''}"
						>
							{#if budget.level !== 'ok'}<TriangleAlert class="size-3" aria-hidden="true" />{/if}
							Budget: {hours(budget.usedMinutes)} von {budget.budgetHours} h ({budget.percent}%)
						</span>
					{/if}
				</p>
			{/if}

			<div class="max-h-72 overflow-y-auto rounded-xl border border-border">
				{#if loading}
					<p class="p-4 text-sm text-muted-foreground">Laden …</p>
				{:else if entries.length === 0}
					<p class="p-4 text-sm text-muted-foreground">
						{from || to
							? 'Keine offenen verrechenbaren Einträge in diesem Zeitraum.'
							: 'Keine offenen verrechenbaren Einträge in diesem Projekt.'}
					</p>
				{:else}
					<Table.Root>
						<Table.Header>
							<Table.Row>
								<Table.Head class="w-8"
									><input
										type="checkbox"
										aria-label="Alle wählen"
										checked={selected.size === entries.length}
										onchange={(e) =>
											(selected = e.currentTarget.checked
												? new Set(entries.map((x) => x.id))
												: new Set())}
									/></Table.Head
								>
								<Table.Head>Datum</Table.Head>
								<Table.Head class="w-full max-w-0">Beschreibung</Table.Head>
								<Table.Head class="text-right">Dauer</Table.Head>
							</Table.Row>
						</Table.Header>
						<Table.Body>
							{#each entries as entry (entry.id)}
								<Table.Row>
									<Table.Cell
										><input
											type="checkbox"
											aria-label="Eintrag vom {date(entry.date)} wählen"
											checked={selected.has(entry.id)}
											onchange={() => toggle(entry.id)}
										/></Table.Cell
									>
									<Table.Cell class="tabular-nums">{date(entry.date)}</Table.Cell>
									<Table.Cell class="w-full max-w-0 truncate">{entry.description ?? ''}</Table.Cell>
									<Table.Cell class="text-right tabular-nums"
										>{hours(entry.durationMinutes)}</Table.Cell
									>
								</Table.Row>
							{/each}
						</Table.Body>
					</Table.Root>
				{/if}
			</div>
			<p class="text-xs text-muted-foreground tabular-nums">
				{selected.size === 1 ? '1 Eintrag' : `${selected.size} Einträge`} · {hours(totalMinutes)} · ca.
				{chf(timeValue(totalMinutes, rate))}
			</p>
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy || selected.size === 0}
					>{busy ? 'Übernehmen …' : 'Übernehmen'}</Button
				>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
