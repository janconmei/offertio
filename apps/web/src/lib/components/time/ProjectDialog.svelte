<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Client, Project } from '$lib/api/types';
	import { parseChf, rappenToInput } from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import { Textarea } from '$lib/components/ui/textarea';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		project = null,
		clients,
		defaultClientId = ''
	}: {
		open?: boolean;
		project?: Project | null;
		clients: Client[];
		/** Preselected when a new project is started from a client's page. */
		defaultClientId?: string;
	} = $props();

	const COLORS = [
		{ value: '#2563eb', name: 'Blau' },
		{ value: '#16a34a', name: 'Grün' },
		{ value: '#d97706', name: 'Orange' },
		{ value: '#dc2626', name: 'Rot' },
		{ value: '#7c3aed', name: 'Violett' },
		{ value: '#0891b2', name: 'Türkis' },
		{ value: '#db2777', name: 'Pink' },
		{ value: '#4b5563', name: 'Grau' }
	];

	let name = $state('');
	let clientId = $state('');
	let hourlyRate = $state('');
	let budgetHours = $state('');
	let color = $state(COLORS[0]!.value);
	let description = $state('');
	let busy = $state(false);
	let error = $state<string | null>(null);

	// Seeds the form when the dialog opens; props are read untracked so later prop changes
	// do not wipe what the user typed.
	$effect(() => {
		if (!open) return;
		untrack(() => {
			name = project?.name ?? '';
			clientId = project ? (project.clientId ?? '') : defaultClientId;
			hourlyRate = project ? rappenToInput(project.hourlyRate) : '';
			budgetHours = project?.budgetHours ? String(project.budgetHours) : '';
			color = project?.color ?? COLORS[Math.floor(Math.random() * COLORS.length)]!.value;
			description = project?.description ?? '';
			error = null;
		});
	});

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const rate = hourlyRate.trim() === '' ? undefined : parseChf(hourlyRate);
		if (rate === null || (rate !== undefined && rate < 0)) {
			error = 'Bitte einen gültigen Stundensatz eingeben.';
			return;
		}
		if (project && rate === undefined) {
			error = 'Bitte einen Stundensatz eingeben.';
			return;
		}
		const budget = budgetHours.trim() === '' ? null : Number(budgetHours.replace(',', '.'));
		if (budget !== null && (!Number.isFinite(budget) || budget <= 0)) {
			error = 'Bitte ein gültiges Budget in Stunden eingeben.';
			return;
		}
		busy = true;
		error = null;
		const body = {
			name: name.trim(),
			clientId: clientId || null,
			...(rate !== undefined ? { hourlyRate: rate } : {}),
			budgetHours: budget,
			color,
			description: description.trim() || null
		};
		try {
			if (project) await api.patch(`/projects/${project.id}`, body);
			else await api.post('/projects', body);
			toast.success(project ? 'Projekt gespeichert' : 'Projekt angelegt');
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
			><Dialog.Title>{project ? 'Projekt bearbeiten' : 'Neues Projekt'}</Dialog.Title
			></Dialog.Header
		>
		<form class="grid gap-4 sm:grid-cols-2" onsubmit={submit}>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="prName">Name</Label><Input id="prName" bind:value={name} required />
			</div>
			<div class="space-y-1.5">
				<Label for="prClient">Kunde</Label>
				<NativeSelect id="prClient" bind:value={clientId}>
					<option value="">Intern (kein Kunde)</option>
					{#each clients as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
				</NativeSelect>
			</div>
			<div class="space-y-1.5">
				<Label for="prRate">Stundensatz (CHF)</Label><Input
					id="prRate"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={hourlyRate}
					placeholder={!project && clientId ? 'Standard des Kunden' : undefined}
				/>
			</div>
			<div class="space-y-1.5">
				<Label for="prBudget">Budget (Stunden)</Label><Input
					id="prBudget"
					inputmode="decimal"
					autocomplete="off"
					class="text-right tabular-nums"
					bind:value={budgetHours}
				/>
			</div>
			<fieldset>
				<legend class="mb-2 text-sm font-medium">Farbe</legend>
				<div class="flex flex-wrap gap-2">
					{#each COLORS as c (c.value)}
						<button
							type="button"
							class="size-6 rounded-full outline-none focus-visible:ring-3 focus-visible:ring-ring/50 {color ===
							c.value
								? 'ring-2 ring-foreground ring-offset-2 ring-offset-popover'
								: ''}"
							style="background: {c.value}"
							aria-label={c.name}
							aria-pressed={color === c.value}
							onclick={() => (color = c.value)}
						></button>
					{/each}
				</div>
			</fieldset>
			<div class="space-y-1.5 sm:col-span-2">
				<Label for="prDesc">Beschreibung</Label><Textarea
					id="prDesc"
					rows={2}
					bind:value={description}
				/>
			</div>
			{#if error}<p class="text-sm text-destructive-ink sm:col-span-2" role="alert">{error}</p>{/if}
			<Dialog.Footer class="sm:col-span-2">
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
