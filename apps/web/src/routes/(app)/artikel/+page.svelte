<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import { api, ApiError } from '$lib/api/client';
	import type { CatalogItem } from '$lib/api/types';
	import { chf, UNIT_LABELS } from '$lib/format';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import Fab from '$lib/components/layout/Fab.svelte';
	import CatalogItemDialog from '$lib/components/catalog/CatalogItemDialog.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Badge } from '$lib/components/ui/badge';
	import * as Table from '$lib/components/ui/table';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { Eye, EyeOff, MoreHorizontal, Plus } from '@lucide/svelte';
	import { rowLink } from '$lib/row-link';

	let { data } = $props();
	let query = $state('');
	let showInactive = $state(false);
	let typeFilter = $state<'all' | 'service' | 'product'>('all');
	let dialogOpen = $state(false);
	let editing = $state<CatalogItem | null>(null);

	const filtered = $derived(
		data.items.filter((item) => {
			if (!showInactive && !item.isActive) return false;
			if (typeFilter !== 'all' && item.type !== typeFilter) return false;
			const q = query.trim().toLowerCase();
			return (
				!q || [item.name, item.description, item.sku].some((v) => v?.toLowerCase().includes(q))
			);
		})
	);

	const TYPE_LABELS: Record<string, string> = { service: 'Dienstleistung', product: 'Produkt' };
	const activeItems = $derived(data.items.filter((i) => i.isActive));
	const inactiveCount = $derived(data.items.length - activeItems.length);
	const filters = $derived([
		{ value: 'all', label: 'Alle', n: activeItems.length },
		{
			value: 'service',
			label: 'Dienstleistungen',
			n: activeItems.filter((i) => i.type === 'service').length
		},
		{
			value: 'product',
			label: 'Produkte',
			n: activeItems.filter((i) => i.type === 'product').length
		}
	] as const);

	function resetFilters() {
		query = '';
		typeFilter = 'all';
		showInactive = activeItems.length === 0;
	}

	function openNew() {
		editing = null;
		dialogOpen = true;
	}

	function openEdit(item: CatalogItem) {
		editing = item;
		dialogOpen = true;
	}

	async function toggleActive(item: CatalogItem) {
		try {
			await api.patch(`/catalog-items/${item.id}`, { isActive: !item.isActive });
			toast.success(item.isActive ? 'Artikel deaktiviert' : 'Artikel aktiviert');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Ändern fehlgeschlagen');
		}
	}

	async function remove(item: CatalogItem) {
		const ok = await confirmDialog({
			title: `${item.name} löschen?`,
			description:
				'Der Artikel kommt in den Papierkorb. Steht er auf finalisierten Dokumenten, wird er nur deaktiviert.',
			confirmLabel: 'Löschen',
			destructive: true
		});
		if (!ok) return;
		try {
			const result = await api.delete<CatalogItem>(`/catalog-items/${item.id}`);
			toast.success(
				result.deletedAt
					? 'Artikel in den Papierkorb verschoben'
					: 'Artikel deaktiviert, weil er auf finalisierten Dokumenten steht'
			);
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Löschen fehlgeschlagen');
		}
	}
</script>

<svelte:head><title>Artikel – Offertio</title></svelte:head>

<PageHeader title="Artikel" description="Deine Preisliste für Offerten und Rechnungen.">
	{#snippet actions()}
		<Button onclick={openNew}><Plus class="size-4" aria-hidden="true" /> Neuer Artikel</Button>
	{/snippet}
</PageHeader>

<div class="mb-4 space-y-2">
	<Input
		type="search"
		class="w-full sm:max-w-xs"
		placeholder="Name, Beschreibung oder Nummer"
		bind:value={query}
		aria-label="Artikel suchen"
	/>
	<div
		class="-mx-4 -my-1 flex [scrollbar-width:none] gap-1 overflow-x-auto px-4 py-1 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
		role="group"
		aria-label="Nach Art filtern"
	>
		{#each filters as filter (filter.value)}
			<Button
				size="sm"
				class="shrink-0 {typeFilter === filter.value ? '' : 'text-muted-foreground'}"
				variant={typeFilter === filter.value ? 'secondary' : 'ghost'}
				aria-pressed={typeFilter === filter.value}
				onclick={() => (typeFilter = filter.value)}
			>
				{filter.label}
				{#if filter.n > 0}
					<span class="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums"
						>{filter.n}</span
					>
				{/if}
			</Button>
		{/each}
	</div>
</div>

{#if filtered.length === 0}
	<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
		<p class="font-medium">{data.items.length === 0 ? 'Noch keine Artikel' : 'Keine Treffer'}</p>
		{#if data.items.length === 0}
			<p class="mt-1 text-sm text-muted-foreground">
				Artikel sparen Tipparbeit: Name, Preis und MWST sind beim Erfassen einer Position vorbelegt.
			</p>
			<Button class="mt-4" variant="outline" onclick={openNew}>Neuer Artikel</Button>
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
					<Table.Head class="w-full max-w-0">Bezeichnung</Table.Head>
					<Table.Head class="hidden sm:table-cell">Einheit</Table.Head>
					<Table.Head class="text-right">Preis</Table.Head>
					<Table.Head class="hidden text-right md:table-cell">MWST</Table.Head>
					<Table.Head class="w-px"><span class="sr-only">Aktionen</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each filtered as item (item.id)}
					{@const toggleLabel = item.isActive ? 'Deaktivieren' : 'Aktivieren'}
					<Table.Row
						class="cursor-pointer {item.isActive ? '' : 'opacity-60'}"
						onclick={rowLink(item.id, () => openEdit(item))}
					>
						<Table.Cell class="w-full max-w-0">
							<div class="flex items-center gap-2">
								<button
									type="button"
									class="block max-w-full truncate text-left font-medium hover:underline focus-visible:underline"
									aria-label="{item.name} bearbeiten"
									onclick={() => openEdit(item)}>{item.name}</button
								>
								{#if !item.isActive}<Badge variant="outline">Inaktiv</Badge>{/if}
							</div>
							<p class="truncate text-xs text-muted-foreground">
								{[TYPE_LABELS[item.type], item.sku, item.description].filter(Boolean).join(' · ')}
							</p>
						</Table.Cell>
						<Table.Cell class="hidden sm:table-cell"
							>{UNIT_LABELS[item.unit] ?? item.unit}</Table.Cell
						>
						<Table.Cell class="text-right tabular-nums">
							{chf(item.unitPrice)}
							<p class="text-xs text-muted-foreground sm:hidden">
								{UNIT_LABELS[item.unit] ?? item.unit}
							</p>
						</Table.Cell>
						<Table.Cell class="hidden text-right tabular-nums md:table-cell"
							>{item.vatRate}%</Table.Cell
						>
						<Table.Cell>
							<div class="hidden justify-end gap-1 sm:flex">
								<Button
									size="xs"
									variant="ghost"
									aria-label="{item.name} {toggleLabel.toLowerCase()}"
									onclick={() => toggleActive(item)}>{toggleLabel}</Button
								>
								<Button
									size="xs"
									variant="ghost"
									class="text-destructive hover:text-destructive"
									aria-label="{item.name} löschen"
									onclick={() => remove(item)}>Löschen</Button
								>
							</div>
							<div class="sm:hidden">
								<DropdownMenu.Root>
									<DropdownMenu.Trigger>
										{#snippet child({ props })}
											<Button
												size="icon-sm"
												variant="ghost"
												{...props}
												aria-label="Aktionen für {item.name}"
											>
												<MoreHorizontal class="size-4" aria-hidden="true" />
											</Button>
										{/snippet}
									</DropdownMenu.Trigger>
									<DropdownMenu.Content align="end" class="w-auto min-w-40">
										<DropdownMenu.Item onSelect={() => toggleActive(item)}
											>{toggleLabel}</DropdownMenu.Item
										>
										<DropdownMenu.Separator />
										<DropdownMenu.Item variant="destructive" onSelect={() => remove(item)}
											>Löschen</DropdownMenu.Item
										>
									</DropdownMenu.Content>
								</DropdownMenu.Root>
							</div>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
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

<Fab label="Neuer Artikel" onclick={openNew} />

<CatalogItemDialog item={editing} bind:open={dialogOpen} />
