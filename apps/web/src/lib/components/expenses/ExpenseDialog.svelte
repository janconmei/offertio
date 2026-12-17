<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Expense, Project } from '$lib/api/types';
	import {
		EXPENSE_CATEGORY_LABELS,
		RECURRENCE_LABELS,
		createdAndChanged,
		parseChf,
		rappenToInput,
		todayZurich
	} from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import * as Dialog from '$lib/components/ui/dialog';
	import FileUpload from '$lib/components/FileUpload.svelte';

	let {
		open = $bindable(false),
		expense = null,
		projects,
		recurringDefault = false
	}: {
		open?: boolean;
		expense?: Expense | null;
		projects: Project[];
		recurringDefault?: boolean;
	} = $props();

	let category = $state('other');
	let vendor = $state('');
	let description = $state('');
	let amount = $state('');
	let vatAmount = $state('');
	let day = $state(todayZurich());
	let projectId = $state('');
	let isRecurring = $state(false);
	let interval = $state('monthly');
	let endDate = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	async function removeReceipt() {
		if (!expense) return;
		const ok = await confirmDialog({
			title: 'Beleg entfernen?',
			confirmLabel: 'Entfernen',
			destructive: true
		});
		if (!ok) return;
		try {
			await api.delete(`/expenses/${expense.id}/receipt`);
			toast.success('Beleg entfernt');
			await invalidateAll();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Entfernen fehlgeschlagen');
		}
	}

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			category = expense?.category ?? 'other';
			vendor = expense?.vendor ?? '';
			description = expense?.description ?? '';
			amount = expense ? rappenToInput(expense.amount) : '';
			vatAmount = expense?.vatAmount ? rappenToInput(expense.vatAmount) : '';
			day = expense?.date ?? todayZurich();
			projectId = expense?.projectId ?? '';
			isRecurring = expense?.isRecurring ?? recurringDefault;
			interval = expense?.recurrenceInterval ?? 'monthly';
			endDate = expense?.recurrenceEndDate ?? '';
			error = null;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const rappen = parseChf(amount);
		if (rappen === null || rappen <= 0) {
			error = 'Bitte einen Betrag grösser als 0 eingeben.';
			return;
		}
		const vat = vatAmount.trim() === '' ? null : parseChf(vatAmount);
		if (vat === null && vatAmount.trim() !== '') {
			error = 'Bitte einen gültigen Vorsteuerbetrag eingeben.';
			return;
		}
		busy = true;
		error = null;
		const body = {
			category,
			vendor: vendor.trim(),
			description: description.trim(),
			amount: rappen,
			vatAmount: vat,
			date: day,
			projectId: projectId || null,
			isRecurring,
			recurrenceInterval: isRecurring ? interval : null,
			recurrenceEndDate: isRecurring && endDate ? endDate : null
		};
		try {
			if (expense) await api.patch(`/expenses/${expense.id}`, body);
			else await api.post('/expenses', body);
			// A recurring template books what is already due right away; if this fails, the daily run does it.
			if (isRecurring) await api.post('/maintenance/sweep', {}).catch(() => undefined);
			toast.success(expense ? 'Ausgabe gespeichert' : 'Ausgabe erfasst');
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
	<Dialog.Content class="sm:max-w-lg">
		<Dialog.Header
			><Dialog.Title>{expense ? 'Ausgabe bearbeiten' : 'Neue Ausgabe'}</Dialog.Title></Dialog.Header
		>
		<form class="grid gap-4 sm:grid-cols-2" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="exVendor">Lieferant</Label><Input id="exVendor" bind:value={vendor} required />
			</div>
			<div class="space-y-1.5">
				<Label for="exCategory">Kategorie</Label>
				<NativeSelect id="exCategory" bind:value={category}>
					{#each Object.entries(EXPENSE_CATEGORY_LABELS) as [value, label] (value)}<option {value}
							>{label}</option
						>{/each}
				</NativeSelect>
			</div>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="exDesc">Beschreibung</Label><Input
					id="exDesc"
					bind:value={description}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="exAmount">Betrag brutto (CHF)</Label><Input
					id="exAmount"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={amount}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="exVat">davon MWST (CHF, optional)</Label><Input
					id="exVat"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={vatAmount}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="exDate">{isRecurring ? 'Startdatum' : 'Datum'}</Label><Input
					id="exDate"
					type="date"
					bind:value={day}
					required
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="exProject">Projekt</Label>
				<NativeSelect id="exProject" bind:value={projectId}>
					<option value="">Kein Projekt</option>
					{#each projects as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
				</NativeSelect>
			</div>
			<label class="flex items-center gap-2 text-sm sm:col-span-2"
				><input type="checkbox" bind:checked={isRecurring} /> Wiederkehrend</label
			>
			{#if isRecurring}
				<div class="space-y-1.5">
					<Label for="exInterval">Intervall</Label>
					<NativeSelect id="exInterval" bind:value={interval}>
						{#each Object.entries(RECURRENCE_LABELS) as [value, label] (value)}<option {value}
								>{label}</option
							>{/each}
					</NativeSelect>
				</div>
				<div class="space-y-1.5">
					<Label for="exEnd">Endet am (optional)</Label><Input
						id="exEnd"
						type="date"
						bind:value={endDate}
					/>
				</div>
			{/if}
			{#if expense}
				<div class="space-y-1 sm:col-span-2">
					<div class="flex flex-wrap items-center gap-2 text-sm">
						<span class="font-medium">Beleg</span>
						{#if expense.receiptFileId}
							<Button
								size="xs"
								variant="ghost"
								href="/api/v1/expenses/{expense.id}/receipt"
								target="_blank"
								rel="noopener">Anzeigen</Button
							>
							<Button
								size="xs"
								variant="ghost"
								class="text-destructive hover:text-destructive"
								onclick={removeReceipt}>Entfernen</Button
							>
						{:else}
							<span class="text-muted-foreground">keiner</span>
						{/if}
						<FileUpload
							path="/expenses/{expense.id}/receipt"
							label={expense.receiptFileId ? 'Beleg ersetzen' : 'Beleg hochladen'}
							onuploaded={() => invalidateAll()}
						/>
					</div>
					<p class="text-xs text-muted-foreground">PDF, PNG oder JPG, max. 10 MB.</p>
				</div>
			{:else}
				<p class="text-xs text-muted-foreground sm:col-span-2">
					Einen Beleg kannst du nach dem Speichern anhängen.
				</p>
			{/if}
			{#if error}<p class="text-sm text-destructive-ink sm:col-span-2" role="alert">{error}</p>{/if}
			{#if expense}
				<p class="text-xs text-muted-foreground tabular-nums sm:col-span-2">
					{createdAndChanged(expense.createdAt, expense.updatedAt)}
				</p>
			{/if}
			<Dialog.Footer class="sm:col-span-2">
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
