<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { CatalogItem } from '$lib/api/types';
	import { createdAndChanged, parseChf, rappenToInput, UNIT_LABELS } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Briefcase, ShoppingBag } from '@lucide/svelte';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Dialog from '$lib/components/ui/dialog';

	let { item = null, open = $bindable(false) }: { item?: CatalogItem | null; open?: boolean } =
		$props();

	let name = $state('');
	let description = $state('');
	let type = $state<'service' | 'product'>('service');
	let unit = $state('hour');
	let unitPrice = $state('');
	let vatRate = $state('8.1');
	let sku = $state('');
	let isActive = $state(true);
	let saving = $state(false);
	let error = $state<string | null>(null);

	// Reset the draft whenever the dialog opens for a (different) item.
	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			name = item?.name ?? '';
			description = item?.description ?? '';
			type = item?.type ?? 'service';
			unit = item?.unit ?? 'hour';
			unitPrice = rappenToInput(item?.unitPrice ?? null);
			vatRate = String(item?.vatRate ?? 8.1);
			sku = item?.sku ?? '';
			isActive = item?.isActive ?? true;
			error = null;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const price = parseChf(unitPrice);
		if (price === null || price < 0) {
			error = 'Bitte einen gültigen Preis eingeben.';
			return;
		}
		saving = true;
		error = null;
		const body = {
			name: name.trim(),
			description: description.trim() || null,
			type,
			unit,
			unitPrice: price,
			vatRate: Number(vatRate),
			sku: sku.trim() || null,
			isActive
		};
		try {
			if (item) await api.patch(`/catalog-items/${item.id}`, body);
			else await api.post('/catalog-items', body);
			toast.success(item ? 'Artikel gespeichert' : 'Artikel angelegt');
			open = false;
			await invalidateAll();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			saving = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header>
			<Dialog.Title>{item ? 'Artikel bearbeiten' : 'Neuer Artikel'}</Dialog.Title>
		</Dialog.Header>
		<form class="grid gap-4 sm:grid-cols-2" onsubmit={submit}>
			<fieldset class="sm:col-span-2">
				<legend class="mb-2 text-sm font-medium">Art</legend>
				<div class="grid grid-cols-2 gap-2">
					{#each [{ value: 'service', label: 'Dienstleistung', icon: Briefcase }, { value: 'product', label: 'Produkt', icon: ShoppingBag }] as const as option (option.value)}
						<label
							data-slot="choice-card"
							class="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-2 py-3 text-sm shadow-xs transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/30 dark:bg-input/30 has-checked:[&_svg]:text-primary"
						>
							<input
								type="radio"
								class="sr-only"
								name="itemType"
								value={option.value}
								bind:group={type}
							/>
							<option.icon class="size-5 text-muted-foreground" aria-hidden="true" />
							{option.label}
						</label>
					{/each}
				</div>
			</fieldset>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="itemName">Bezeichnung</Label><Input id="itemName" bind:value={name} required />
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="itemDescription">Beschreibung</Label><Textarea
					id="itemDescription"
					bind:value={description}
					rows={2}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="itemUnit">Einheit</Label>
				<NativeSelect id="itemUnit" bind:value={unit}>
					{#each Object.entries(UNIT_LABELS) as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="itemPrice">Preis (CHF)</Label><Input
					id="itemPrice"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={unitPrice}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="itemVat">MWST</Label>
				<NativeSelect id="itemVat" bind:value={vatRate}>
					<option value="8.1">8.1% (Normalsatz)</option>
					<option value="3.8">3.8% (Beherbergung)</option>
					<option value="2.6">2.6% (reduziert)</option>
					<option value="0">0% (befreit)</option>
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="itemSku">Artikelnummer</Label><Input id="itemSku" bind:value={sku} />
			</div>
			<label class="flex items-start gap-2 text-sm sm:col-span-2">
				<input type="checkbox" class="mt-0.5" bind:checked={isActive} />
				<span>
					Aktiv
					<span class="block text-xs text-muted-foreground"
						>Inaktive Artikel stehen beim Erfassen nicht zur Auswahl.</span
					>
				</span>
			</label>
			{#if error}<p class="text-sm text-destructive-ink sm:col-span-2" role="alert">{error}</p>{/if}
			{#if item}
				<p class="text-xs text-muted-foreground tabular-nums sm:col-span-2">
					{createdAndChanged(item.createdAt, item.updatedAt)}
				</p>
			{/if}
			<Dialog.Footer class="sm:col-span-2">
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={saving}>{saving ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
