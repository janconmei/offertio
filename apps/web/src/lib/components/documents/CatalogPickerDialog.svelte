<script lang="ts">
	import { untrack } from 'svelte';
	import type { CatalogItem } from '$lib/api/types';
	import { filterCatalog, pickerQuantity } from '$lib/documents/catalog-picker';
	import { chf, UNIT_LABELS } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Input } from '$lib/components/ui/input';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		catalog,
		priced,
		onadd
	}: {
		open?: boolean;
		catalog: CatalogItem[];
		priced: boolean;
		onadd: (picks: { item: CatalogItem; quantity: number }[]) => void;
	} = $props();

	let query = $state('');
	// Quantity as typed, per chosen article. Choices survive a change of the search.
	let picks = $state<Record<string, string>>({});

	const visible = $derived(filterCatalog(catalog, query));
	const chosen = $derived(catalog.filter((item) => picks[item.id] !== undefined));
	const quantityOf = (item: CatalogItem) => pickerQuantity(picks[item.id] ?? '');
	const invalid = $derived(chosen.some((item) => quantityOf(item) === null));

	$effect(() => {
		if (!open) return;
		untrack(() => {
			query = '';
			picks = {};
		});
	});

	function toggle(item: CatalogItem, checked: boolean) {
		if (checked) picks[item.id] = '1';
		else delete picks[item.id];
	}

	function submit(event: SubmitEvent) {
		event.preventDefault();
		if (chosen.length === 0 || invalid) return;
		onadd(chosen.map((item) => ({ item, quantity: quantityOf(item)! })));
		open = false;
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>Artikel übernehmen</Dialog.Title>
			<Dialog.Description>Wähle einen oder mehrere Artikel und ihre Menge.</Dialog.Description>
		</Dialog.Header>
		<form class="grid gap-4" onsubmit={submit}>
			<Input
				type="search"
				placeholder="Name, Beschreibung oder Artikelnummer"
				aria-label="Artikel suchen"
				autocomplete="off"
				bind:value={query}
			/>
			<ul
				class="max-h-[50vh] divide-y divide-border overflow-y-auto rounded-xl border border-border"
			>
				{#each visible as item (item.id)}
					{@const checked = picks[item.id] !== undefined}
					<li class="flex items-center gap-3 px-3 py-2">
						<Checkbox
							id="pick-{item.id}"
							{checked}
							onCheckedChange={(value) => toggle(item, value === true)}
						/>
						<label for="pick-{item.id}" class="min-w-0 flex-1 cursor-pointer text-sm">
							<span class="block font-medium wrap-anywhere">{item.name}</span>
							<span class="block text-xs wrap-anywhere text-muted-foreground tabular-nums">
								{#if priced}{chf(item.unitPrice)} / {UNIT_LABELS[item.unit] ??
										item.unit}{:else}{UNIT_LABELS[item.unit] ?? item.unit}{/if}{item.sku
									? ` · ${item.sku}`
									: ''}
							</span>
						</label>
						{#if checked}
							<Input
								class="w-20 shrink-0 text-right tabular-nums"
								inputmode="decimal"
								autocomplete="off"
								aria-label="Menge, {item.name}"
								aria-invalid={quantityOf(item) === null ? true : undefined}
								bind:value={picks[item.id]}
							/>
						{/if}
					</li>
				{:else}
					<li class="p-4 text-sm text-muted-foreground">Keine Artikel gefunden.</li>
				{/each}
			</ul>
			{#if invalid}
				<p class="text-sm text-destructive-ink" role="alert">
					Bitte eine Menge grösser als 0 eingeben.
				</p>
			{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={chosen.length === 0 || invalid}
					>{chosen.length === 0
						? 'Übernehmen'
						: chosen.length === 1
							? '1 Artikel übernehmen'
							: `${chosen.length} Artikel übernehmen`}</Button
				>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
