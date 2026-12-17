<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { api, ApiError } from '$lib/api/client';
	import type { Client, DocumentWithLines, Pipeline } from '$lib/api/types';
	import { DOCUMENT_TYPE_LABELS } from '$lib/format';
	import { basicsIssues, WIZARD_STEPS } from '$lib/documents/wizard';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import ClientForm from '$lib/components/clients/ClientForm.svelte';
	import WizardSteps from '$lib/components/documents/WizardSteps.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Card from '$lib/components/ui/card';
	import { FileText, Plus, Receipt, Truck } from '@lucide/svelte';

	let { data } = $props();

	const types = ['offer', 'invoice', 'delivery_note'] as const;
	const typeIcons = { offer: FileText, invoice: Receipt, delivery_note: Truck };
	type NewType = (typeof types)[number];
	const initial = untrack(() => data);
	const initialType = types.find((t) => t === initial.preselectedType) ?? 'offer';

	const preselected = initial.clients.find((c) => c.id === initial.preselectedClientId);
	// No default client: a wrong guess would have to be corrected later.
	let clientId = $state(preselected?.id ?? '');
	let type = $state<NewType>(initialType);
	let title = $state('');
	let titleTouched = $state(false);
	let busy = $state(false);
	let error = $state<string | null>(null);
	let attempted = $state(false);
	let addingClient = $state(false);

	const client = $derived(data.clients.find((c) => c.id === clientId) ?? null);
	const suggestedTitle = $derived(
		client ? `${DOCUMENT_TYPE_LABELS[type]} für ${client.name}` : (DOCUMENT_TYPE_LABELS[type] ?? '')
	);
	$effect(() => {
		if (!titleTouched) title = suggestedTitle;
	});

	const issues = $derived(attempted ? basicsIssues({ clientId, title }) : []);
	const tagSuggestions = $derived([...new Set(data.clients.flatMap((c) => c.tags))].sort());

	async function focusField(id: string) {
		await tick();
		document.getElementById(id)?.focus();
	}

	function openNewClient() {
		addingClient = true;
		void focusField('name');
	}

	function closeNewClient() {
		addingClient = false;
		void focusField('client');
	}

	async function clientCreated(created: Client) {
		await invalidateAll();
		clientId = created.id;
		closeNewClient();
	}

	// A retry after a failed document request reuses the pipeline it already created,
	// unless the client or title changed in between.
	let createdPipeline: { id: string; clientId: string; title: string } | null = null;

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		attempted = true;
		if (basicsIssues({ clientId, title }).length > 0) return;
		const trimmed = title.trim();
		busy = true;
		error = null;
		try {
			if (createdPipeline?.clientId !== clientId || createdPipeline?.title !== trimmed) {
				const pipeline = await api.post<Pipeline>('/pipelines', { clientId, title: trimmed });
				createdPipeline = { id: pipeline.id, clientId, title: trimmed };
			}
			const pipelineId = createdPipeline.id;
			const created = await api.post<DocumentWithLines>('/documents', {
				pipelineId,
				type,
				lines: []
			});
			// Replaces this page in the history: going back must not offer a second Vorgang.
			await goto(`/dokumente/${pipelineId}/${created.document.id}/assistent?schritt=positionen`, {
				replaceState: true
			});
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Erstellen fehlgeschlagen.';
			busy = false;
		}
	}
</script>

<svelte:head><title>Neues Dokument – Offertio</title></svelte:head>
<PageHeader
	title="Neues Dokument"
	description="Ein Vorgang bündelt alle Dokumente eines Auftrags."
/>

<WizardSteps current="grundlagen" draft={null} />

{#if addingClient}
	<h2 class="mb-1 text-lg font-semibold">Neuer Kunde</h2>
	<p class="mb-4 text-sm text-muted-foreground">
		Nach dem Speichern geht es hier mit dem neuen Kunden weiter.
	</p>
	<ClientForm {tagSuggestions} onsaved={clientCreated} oncancel={closeNewClient} />
{:else}
	<p class="text-xs text-muted-foreground">Schritt 1 von {WIZARD_STEPS.length}</p>
	<h2 class="mb-4 text-lg font-semibold">Grundlagen</h2>

	<form class="max-w-xl space-y-6" novalidate onsubmit={submit}>
		<Card.Root>
			<Card.Content class="space-y-6">
				<fieldset>
					<legend class="mb-2 text-sm font-medium">Dokumenttyp</legend>
					<div class="grid grid-cols-3 gap-2">
						{#each types as value (value)}
							{@const Icon = typeIcons[value]}
							<label
								data-slot="choice-card"
								class="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-input bg-card px-2 py-3 text-sm shadow-xs transition-colors hover:border-primary/40 has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:border-ring has-focus-visible:ring-3 has-focus-visible:ring-ring/30 dark:bg-input/30 has-checked:[&_svg]:text-primary"
							>
								<input type="radio" class="sr-only" name="type" {value} bind:group={type} />
								<Icon class="size-5 text-muted-foreground" aria-hidden="true" />
								{DOCUMENT_TYPE_LABELS[value]}
							</label>
						{/each}
					</div>
				</fieldset>

				<div class="space-y-1.5">
					{#if data.clients.length === 0}
						<p class="text-sm font-medium">Kunde</p>
						<p class="text-sm text-muted-foreground">Noch keine Kunden.</p>
						<Button type="button" size="sm" variant="outline" onclick={openNewClient}
							><Plus class="size-4" aria-hidden="true" /> Kunde anlegen</Button
						>
					{:else}
						<div class="flex items-center justify-between">
							<Label for="client">Kunde</Label>
							<Button type="button" size="xs" variant="ghost" onclick={openNewClient}
								><Plus class="size-3.5" aria-hidden="true" /> Neuer Kunde</Button
							>
						</div>
						<NativeSelect
							id="client"
							bind:value={clientId}
							aria-invalid={attempted && !clientId ? true : undefined}
						>
							<option value="" disabled>Kunde wählen …</option>
							{#each data.clients as c (c.id)}
								<option value={c.id}>{c.name}{c.city ? ` · ${c.city}` : ''}</option>
							{/each}
						</NativeSelect>
					{/if}
				</div>

				<div class="space-y-1.5">
					<Label for="title">Titel des Vorgangs</Label>
					<Input
						id="title"
						bind:value={title}
						oninput={() => (titleTouched = true)}
						maxlength={200}
						aria-invalid={attempted && !title.trim() ? true : undefined}
						aria-describedby="title-hint"
					/>
					<p id="title-hint" class="text-xs text-muted-foreground">
						Benennt den Vorgang und erscheint als Betreff auf dem Dokument.
					</p>
				</div>
			</Card.Content>
		</Card.Root>

		<p class="text-sm text-muted-foreground">
			Mit dem nächsten Schritt wird der Entwurf angelegt. Der Typ lässt sich danach nicht mehr
			ändern, alles Weitere speichert sich laufend.
		</p>

		{#if issues.length > 0}
			<ul role="alert" class="space-y-1 text-sm text-destructive-ink">
				{#each issues as issue (issue)}<li>{issue}</li>{/each}
			</ul>
		{/if}
		{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}

		<div class="flex flex-wrap gap-2">
			<Button type="submit" disabled={busy}
				>{busy ? 'Erstellen …' : 'Weiter zu den Positionen'}</Button
			>
			<Button
				type="button"
				variant="ghost"
				href={preselected ? `/kunden/${preselected.id}` : '/dokumente'}>Abbrechen</Button
			>
		</div>
	</form>
{/if}
