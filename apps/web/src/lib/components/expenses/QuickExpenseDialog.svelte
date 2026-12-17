<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { EXPENSE_CATEGORY_LABELS, parseChf, todayZurich } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Dialog from '$lib/components/ui/dialog';
	import {
		Building2,
		Code,
		Megaphone,
		Monitor,
		MoreHorizontal,
		Plane,
		Receipt,
		Shield
	} from '@lucide/svelte';

	let { open = $bindable(false) }: { open?: boolean } = $props();

	const ICONS = {
		office: Building2,
		travel: Plane,
		equipment: Monitor,
		software: Code,
		marketing: Megaphone,
		insurance: Shield,
		tax: Receipt,
		other: MoreHorizontal
	} as const;
	const categories = Object.keys(ICONS) as (keyof typeof ICONS)[];

	let amount = $state('');
	let vendor = $state('');
	let description = $state('');
	let category = $state<keyof typeof ICONS>('other');
	let busy = $state(false);
	let error = $state<string | null>(null);

	$effect(() => {
		if (!open) return;
		amount = '';
		vendor = '';
		description = '';
		category = 'other';
		error = null;
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const rappen = parseChf(amount);
		if (rappen === null || rappen <= 0) {
			error = 'Bitte einen Betrag grösser als 0 eingeben.';
			return;
		}
		busy = true;
		error = null;
		try {
			await api.post('/expenses', {
				category,
				vendor: vendor.trim(),
				// Optional here as in the old app; the model requires one, and the migration fills it the same way.
				description: description.trim() || vendor.trim(),
				amount: rappen,
				date: todayZurich(),
				isRecurring: false
			});
			toast.success('Ausgabe erfasst');
			open = false;
			await invalidateAll();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header><Dialog.Title>Schnell erfassen</Dialog.Title></Dialog.Header>
		<form class="space-y-4" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="quickAmount">Betrag brutto (CHF)</Label><Input
					id="quickAmount"
					inputmode="decimal"
					autocomplete="off"
					class="text-right text-lg tabular-nums"
					bind:value={amount}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="quickVendor">Lieferant</Label><Input
					id="quickVendor"
					bind:value={vendor}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="quickDescription">Beschreibung (optional)</Label><Input
					id="quickDescription"
					bind:value={description}
				/>
			</div>
			<fieldset>
				<legend class="mb-2 text-sm font-medium">Kategorie</legend>
				<div class="grid grid-cols-4 gap-2">
					{#each categories as value (value)}
						{@const Icon = ICONS[value]}
						<label
							data-slot="choice-card"
							class="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-input bg-card px-1 py-2 text-[11px] shadow-xs transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/30 dark:bg-input/30 has-checked:[&_svg]:text-primary"
						>
							<input
								type="radio"
								class="sr-only"
								name="quickCategory"
								{value}
								bind:group={category}
							/>
							<Icon class="size-4 text-muted-foreground" aria-hidden="true" />
							<span class="max-w-full truncate">{EXPENSE_CATEGORY_LABELS[value]}</span>
						</label>
					{/each}
				</div>
			</fieldset>
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
