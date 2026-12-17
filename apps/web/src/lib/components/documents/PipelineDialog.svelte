<script lang="ts">
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { Client, Pipeline } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import { NativeSelect } from '$lib/components/ui/native-select';
	import * as Dialog from '$lib/components/ui/dialog';

	let {
		open = $bindable(false),
		pipeline,
		clientName,
		clientLocked,
		onsaved
	}: {
		open?: boolean;
		pipeline: Pipeline;
		/** Shown even if the client is no longer in the list of live clients. */
		clientName: string;
		/** Set once a document is finalized: its snapshot names this client. */
		clientLocked: boolean;
		onsaved: () => void | Promise<void>;
	} = $props();

	let title = $state('');
	let clientId = $state('');
	let clients = $state<Client[]>([]);
	let busy = $state(false);
	let error = $state<string | null>(null);

	const listed = $derived(clients.some((c) => c.id === pipeline.clientId));
	const clientChanged = $derived(clientId !== '' && clientId !== pipeline.clientId);

	$effect(() => {
		if (!open) return;
		untrack(() => {
			title = pipeline.title;
			clientId = pipeline.clientId;
			error = null;
			if (!clientLocked) void loadClients();
		});
	});

	async function loadClients() {
		try {
			clients = await api.get<Client[]>('/clients');
		} catch {
			error = 'Die Kunden konnten nicht geladen werden.';
		}
	}

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		const trimmed = title.trim();
		if (trimmed === '') {
			error = 'Bitte einen Titel eingeben.';
			return;
		}
		busy = true;
		error = null;
		try {
			await api.patch(`/pipelines/${pipeline.id}`, {
				...(trimmed !== pipeline.title ? { title: trimmed } : {}),
				...(clientId !== pipeline.clientId ? { clientId } : {})
			});
			toast.success('Vorgang gespeichert');
			open = false;
			await onsaved();
		} catch (e) {
			error = e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen.';
		} finally {
			busy = false;
		}
	}
</script>

<Dialog.Root bind:open>
	<Dialog.Content class="sm:max-w-md">
		<Dialog.Header>
			<Dialog.Title>Vorgang bearbeiten</Dialog.Title>
			<Dialog.Description
				>Bereits finalisierte PDF behalten den Titel, mit dem sie erstellt wurden.</Dialog.Description
			>
		</Dialog.Header>
		<form class="grid gap-4" onsubmit={submit}>
			<div class="space-y-1.5">
				<Label for="pipelineTitle">Titel</Label>
				<Input id="pipelineTitle" bind:value={title} maxlength={200} required />
			</div>
			<div class="space-y-1.5">
				<Label for="pipelineClient">Kunde</Label>
				<NativeSelect
					id="pipelineClient"
					bind:value={clientId}
					disabled={clientLocked}
					aria-describedby={clientLocked || clientChanged ? 'pipelineClientHint' : undefined}
				>
					{#if !listed}<option value={pipeline.clientId}>{clientName}</option>{/if}
					{#each clients as c (c.id)}
						<option value={c.id}>{c.name}{c.city ? ` · ${c.city}` : ''}</option>
					{/each}
				</NativeSelect>
				{#if clientLocked}
					<p id="pipelineClientHint" class="text-xs text-muted-foreground">
						Der Kunde steht fest, sobald ein Dokument finalisiert ist.
					</p>
				{:else if clientChanged}
					<p id="pipelineClientHint" class="text-xs text-muted-foreground">
						Zahlungsfrist und Rabatt der Entwürfe bleiben unverändert. Bitte prüfe sie.
					</p>
				{/if}
			</div>
			{#if error}<p class="text-sm text-destructive-ink" role="alert">{error}</p>{/if}
			<Dialog.Footer>
				<Button type="button" variant="ghost" onclick={() => (open = false)}>Abbrechen</Button>
				<Button type="submit" disabled={busy}>{busy ? 'Speichern …' : 'Speichern'}</Button>
			</Dialog.Footer>
		</form>
	</Dialog.Content>
</Dialog.Root>
