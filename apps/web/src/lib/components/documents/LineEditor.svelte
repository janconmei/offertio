<script lang="ts" module>
	export interface EditableLine {
		key: string;
		id: string | null;
		name: string;
		description: string;
		quantity: string;
		unit: string;
		unitPrice: string;
		discountPct: string;
		vatRate: string;
		lineTotal: number | null;
		/** Edited since the last save: the total shown is from the server and may be out of date. */
		stale: boolean;
		catalogItemId: string | null;
		projectId: string | null;
	}
</script>

<script lang="ts">
	import { tick } from 'svelte';
	import type { CatalogItem } from '$lib/api/types';
	import { chf, rappenToInput, UNIT_LABELS } from '$lib/format';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Textarea } from '$lib/components/ui/textarea';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { ArrowDown, ArrowUp, BookmarkPlus, Clock, Package, Plus, Trash2 } from '@lucide/svelte';
	import CatalogPickerDialog from './CatalogPickerDialog.svelte';

	let {
		lines = $bindable([]),
		catalog,
		priced,
		withVat,
		defaultVatRate,
		markIncomplete = false,
		ontimeimport,
		onsavetocatalog,
		onchange
	}: {
		lines: EditableLine[];
		catalog: CatalogItem[];
		priced: boolean;
		withVat: boolean;
		defaultVatRate: number;
		/** Highlights lines without a name once they block saving. */
		markIncomplete?: boolean;
		/** Set when time can be imported; adds the third source next to manual and catalog. */
		ontimeimport?: () => void;
		/** Stores a line of this document as a new article. */
		onsavetocatalog?: (line: EditableLine) => void;
		onchange: () => void;
	} = $props();

	let root = $state<HTMLElement | null>(null);
	let pickerOpen = $state(false);
	const vatRates = ['8.1', '3.8', '2.6', '0'];

	// Column templates live here so the header row and the lines cannot drift apart.
	const mainColumns = $derived(
		priced
			? 'grid-cols-[4rem_minmax(0,1.2fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_4.5rem_7rem_6.5rem_7rem]'
			: 'grid-cols-2 lg:grid-cols-[minmax(0,1fr)_4.5rem_7rem]'
	);
	const detailColumns = $derived(
		!priced
			? 'grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto]'
			: withVat
				? 'grid-cols-[5rem_7rem_1fr] lg:grid-cols-[minmax(0,1fr)_4.5rem_7rem_auto]'
				: 'grid-cols-[5rem_1fr] lg:grid-cols-[minmax(0,1fr)_4.5rem_auto]'
	);

	function blank(): EditableLine {
		return {
			key: crypto.randomUUID(),
			id: null,
			name: '',
			description: '',
			quantity: '1',
			unit: 'hour',
			unitPrice: '',
			discountPct: '',
			vatRate: String(defaultVatRate),
			lineTotal: null,
			stale: false,
			catalogItemId: null,
			projectId: null
		};
	}

	async function focusLine(key: string, selector: string) {
		await tick();
		root?.querySelector<HTMLElement>(`[data-line="${key}"] ${selector}`)?.focus();
	}

	function add() {
		const line = blank();
		lines = [...lines, line];
		void focusLine(line.key, 'textarea');
	}

	function addFromCatalog(picks: { item: CatalogItem; quantity: number }[]) {
		const added = picks.map(({ item, quantity }): EditableLine => ({
			...blank(),
			name: item.name,
			description: item.description ?? '',
			quantity: String(quantity),
			unit: item.unit,
			unitPrice: rappenToInput(item.unitPrice),
			vatRate: String(item.vatRate),
			catalogItemId: item.id
		}));
		lines = [...lines, ...added];
		onchange();
	}

	function remove(index: number) {
		lines = lines.filter((_, i) => i !== index);
		onchange();
	}

	async function move(index: number, delta: number) {
		const target = index + delta;
		if (target < 0 || target >= lines.length) return;
		const key = lines[index]!.key;
		const next = [...lines];
		[next[index], next[target]] = [next[target]!, next[index]!];
		lines = next;
		onchange();
		// The pressed arrow may now be disabled at the edge; keep the focus on this line.
		const reachedEdge = target === 0 || target === lines.length - 1;
		const direction = delta < 0 !== reachedEdge ? 'up' : 'down';
		await focusLine(key, `[data-move="${direction}"]`);
	}

	function edited(line: EditableLine) {
		line.stale = true;
		onchange();
	}
</script>

{#snippet toolbar()}
	<Button size="sm" variant="outline" onclick={add}
		><Plus class="size-4" aria-hidden="true" /> Position</Button
	>
	{#if catalog.length > 0}
		<Button size="sm" variant="outline" onclick={() => (pickerOpen = true)}
			><Package class="size-4" aria-hidden="true" /> Aus Artikeln übernehmen</Button
		>
	{/if}
	{#if ontimeimport}
		<Button size="sm" variant="outline" onclick={ontimeimport}
			><Clock class="size-4" aria-hidden="true" /> Zeit importieren</Button
		>
	{/if}
{/snippet}

{#snippet total(line: EditableLine)}
	<span class="tabular-nums {line.stale ? 'opacity-60' : ''}"
		>{line.lineTotal === null ? '–' : chf(line.lineTotal)}</span
	>
{/snippet}

<div bind:this={root} class="space-y-3">
	{#if lines.length === 0}
		<div class="rounded-xl border border-dashed border-border px-6 py-8 text-center">
			<p class="font-medium">Noch keine Positionen</p>
			<p class="mt-1 text-sm text-muted-foreground">
				Manuell erfassen{catalog.length > 0 ? ', aus Artikeln übernehmen' : ''}{ontimeimport
					? ' oder Zeit importieren'
					: ''}.
			</p>
			<div class="mt-4 flex flex-wrap items-center justify-center gap-2">{@render toolbar()}</div>
		</div>
	{:else}
		<div
			class="hidden gap-2 text-[11px] font-medium tracking-wide text-muted-foreground uppercase lg:grid {mainColumns}"
			aria-hidden="true"
		>
			<span>Bezeichnung</span>
			<span class="text-right">Menge</span>
			<span>Einheit</span>
			{#if priced}
				<span class="text-right">Preis (CHF)</span>
				<span class="text-right">Total</span>
			{/if}
		</div>
		<div class="divide-y divide-border">
			{#each lines as line, index (line.key)}
				{@const position = index + 1}
				<div
					role="group"
					aria-label="Position {position}"
					data-line={line.key}
					class="space-y-2 py-3 first:pt-0"
				>
					<div class="grid gap-2 {mainColumns}">
						<Textarea
							class="min-h-9 resize-none py-1.5 {priced
								? 'col-span-3 lg:col-span-1'
								: 'col-span-2 lg:col-span-1'}"
							rows={1}
							onkeydown={(e) => {
								if (e.key === 'Enter') e.preventDefault();
							}}
							placeholder="Bezeichnung"
							aria-label="Bezeichnung, Position {position}"
							aria-invalid={markIncomplete && line.name.trim() === '' ? true : undefined}
							bind:value={line.name}
							oninput={() => edited(line)}
						/>
						<div>
							<span class="mb-1 block text-xs text-muted-foreground lg:hidden" aria-hidden="true"
								>Menge</span
							>
							<Input
								data-field="quantity"
								class="text-right tabular-nums"
								inputmode="decimal"
								autocomplete="off"
								spellcheck={false}
								aria-label="Menge, Position {position}"
								bind:value={line.quantity}
								oninput={() => edited(line)}
							/>
						</div>
						<div>
							<span class="mb-1 block text-xs text-muted-foreground lg:hidden" aria-hidden="true"
								>Einheit</span
							>
							<NativeSelect
								aria-label="Einheit, Position {position}"
								bind:value={line.unit}
								onchange={() => edited(line)}
							>
								{#each Object.entries(UNIT_LABELS) as [value, label] (value)}<option {value}
										>{label}</option
									>{/each}
							</NativeSelect>
						</div>
						{#if priced}
							<div>
								<span class="mb-1 block text-xs text-muted-foreground lg:hidden" aria-hidden="true"
									>Preis (CHF)</span
								>
								<Input
									class="text-right tabular-nums"
									inputmode="decimal"
									autocomplete="off"
									spellcheck={false}
									aria-label="Einzelpreis in CHF, Position {position}"
									bind:value={line.unitPrice}
									oninput={() => edited(line)}
								/>
							</div>
							<div
								class="hidden h-9 items-center justify-end self-start text-sm font-medium whitespace-nowrap lg:flex"
							>
								{@render total(line)}
							</div>
						{/if}
					</div>
					<div class="grid items-end gap-2 {detailColumns}">
						<Textarea
							class="col-span-full min-h-9 resize-none py-1.5 lg:col-span-1"
							rows={1}
							placeholder="Beschreibung (optional)"
							aria-label="Beschreibung, Position {position}"
							bind:value={line.description}
							oninput={() => edited(line)}
						/>
						{#if priced}
							<div>
								<span class="mb-1 block text-xs text-muted-foreground" aria-hidden="true"
									>Rabatt %</span
								>
								<Input
									class="text-right tabular-nums"
									inputmode="decimal"
									autocomplete="off"
									spellcheck={false}
									placeholder="%"
									aria-label="Rabatt in Prozent, Position {position}"
									bind:value={line.discountPct}
									oninput={() => edited(line)}
								/>
							</div>
							{#if withVat}
								<div>
									<span class="mb-1 block text-xs text-muted-foreground" aria-hidden="true"
										>MWST</span
									>
									<NativeSelect
										aria-label="MWST-Satz, Position {position}"
										bind:value={line.vatRate}
										onchange={() => edited(line)}
									>
										{#each vatRates as rate (rate)}<option value={rate}>{rate}%</option>{/each}
									</NativeSelect>
								</div>
							{/if}
						{/if}
						<div class="col-span-full flex items-center justify-between lg:col-span-1">
							<div class="flex flex-wrap items-center gap-0.5">
								<Button
									size="icon-sm"
									variant="ghost"
									title="Nach oben"
									aria-label="Position {position} nach oben"
									data-move="up"
									disabled={index === 0}
									onclick={() => move(index, -1)}><ArrowUp class="size-4" /></Button
								>
								<Button
									size="icon-sm"
									variant="ghost"
									title="Nach unten"
									aria-label="Position {position} nach unten"
									data-move="down"
									disabled={index === lines.length - 1}
									onclick={() => move(index, 1)}><ArrowDown class="size-4" /></Button
								>
								<Button
									size="icon-sm"
									variant="ghost"
									title="Entfernen"
									aria-label="Position {position} entfernen"
									onclick={() => remove(index)}><Trash2 class="size-4" /></Button
								>
								{#if onsavetocatalog && priced && !line.catalogItemId && !line.projectId}
									<Button
										size="icon-sm"
										variant="ghost"
										title="In Artikel speichern"
										aria-label="Position {position} in Artikel speichern"
										onclick={() => onsavetocatalog(line)}><BookmarkPlus class="size-4" /></Button
									>
								{/if}
								{#if line.projectId}
									<Badge variant="outline" class="ml-1">Zeiterfassung</Badge>
								{:else if line.catalogItemId}
									<Badge variant="outline" class="ml-1">Artikel</Badge>
								{/if}
							</div>
							{#if priced}
								<div class="text-sm font-medium whitespace-nowrap lg:hidden">
									{@render total(line)}
								</div>
							{/if}
						</div>
					</div>
				</div>
			{/each}
		</div>
		<div class="flex flex-wrap items-center gap-2">{@render toolbar()}</div>
	{/if}
</div>

<CatalogPickerDialog bind:open={pickerOpen} {catalog} {priced} onadd={addFromCatalog} />
