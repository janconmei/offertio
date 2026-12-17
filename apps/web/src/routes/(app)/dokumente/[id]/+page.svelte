<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import type { ApiDocument, DocumentWithLines } from '$lib/api/types';
	import {
		displayStatus,
		documentLabel,
		DOCUMENT_TYPE_LABELS,
		PIPELINE_STATUS_LABELS,
		STATUS_LABELS,
		STATUS_VARIANT
	} from '$lib/format';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import DocumentCard from '$lib/components/documents/DocumentCard.svelte';
	import PipelineDialog from '$lib/components/documents/PipelineDialog.svelte';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import {
		ArrowLeft,
		FileMinus,
		FileText,
		Pencil,
		Plus,
		Receipt,
		Trash2,
		Truck
	} from '@lucide/svelte';

	let { data } = $props();
	let adding = $state(false);
	let editing = $state(false);
	let removing = $state(false);
	let collapsed = $state<Record<string, boolean>>({});

	const typeIcons = {
		offer: FileText,
		invoice: Receipt,
		delivery_note: Truck,
		credit_note: FileMinus
	};
	const hasFinalized = $derived(data.documents.some((d) => d.finalizedAt !== null));
	const liveOfType = (type: ApiDocument['type']) =>
		data.documents.some((d) => d.type === type && d.status !== 'cancelled');

	async function remove() {
		const ok = await confirmDialog({
			title: 'Vorgang in den Papierkorb verschieben?',
			description:
				'Seine Entwürfe gehen mit. Du kannst alles gemeinsam aus dem Papierkorb wiederherstellen.',
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		removing = true;
		try {
			await api.delete(`/pipelines/${data.pipeline.id}`);
			toast.success('Vorgang gelöscht');
			await goto('/dokumente');
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Löschen fehlgeschlagen');
			removing = false;
		}
	}

	const order = { offer: 0, invoice: 1, delivery_note: 2, credit_note: 3 } as const;
	const documents = $derived(
		[...data.documents].sort(
			(a, b) => order[a.type] - order[b.type] || a.createdAt.localeCompare(b.createdAt)
		)
	);

	function relatedOf(document: ApiDocument): ApiDocument | null {
		const id =
			document.type === 'credit_note' ? document.correctsDocumentId : document.sourceDocumentId;
		return id ? (data.documents.find((d) => d.id === id) ?? null) : null;
	}

	async function addDocument(type: 'offer' | 'invoice' | 'delivery_note') {
		adding = true;
		try {
			const created = await api.post<DocumentWithLines>('/documents', {
				pipelineId: data.pipeline.id,
				type,
				lines: []
			});
			await goto(`/dokumente/${data.pipeline.id}/${created.document.id}/bearbeiten`);
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Erstellen fehlgeschlagen');
			adding = false;
		}
	}
</script>

<svelte:head><title>{data.pipeline.title} – Offertio</title></svelte:head>

<PageHeader title={data.pipeline.title}>
	{#snippet meta()}
		<a
			href="/dokumente"
			class="inline-flex items-center gap-1 hover:text-foreground hover:underline focus-visible:underline"
		>
			<ArrowLeft class="size-3.5" aria-hidden="true" /> Dokumente
		</a>
		<Badge variant={STATUS_VARIANT[data.pipeline.status] ?? 'outline'}
			>{PIPELINE_STATUS_LABELS[data.pipeline.status]}</Badge
		>
	{/snippet}
	{#snippet actions()}
		<Button variant="outline" onclick={() => (editing = true)}
			><Pencil class="size-4" aria-hidden="true" /> Bearbeiten</Button
		>
		{#if !hasFinalized}
			<Button variant="ghost" class="text-destructive" disabled={removing} onclick={remove}
				><Trash2 class="size-4" aria-hidden="true" /> Löschen</Button
			>
		{/if}
	{/snippet}
</PageHeader>

<Card.Root class="mb-4" size="sm">
	<Card.Content class="flex flex-wrap justify-between gap-x-8 gap-y-2 text-sm">
		<address class="wrap-anywhere not-italic">
			<a class="font-medium hover:underline focus-visible:underline" href="/kunden/{data.client.id}"
				>{data.client.name}</a
			>
			{#if data.client.street}<span class="block text-muted-foreground">{data.client.street}</span
				>{/if}
			<span class="block text-muted-foreground"
				>{data.client.postalCode}
				{data.client.city}{data.client.country !== 'CH' ? `, ${data.client.country}` : ''}</span
			>
		</address>
		{#if data.client.email || data.client.phone}
			<div class="wrap-anywhere">
				{#if data.client.email}<a class="block hover:underline" href="mailto:{data.client.email}"
						>{data.client.email}</a
					>{/if}
				{#if data.client.phone}<a class="block hover:underline" href="tel:{data.client.phone}"
						>{data.client.phone}</a
					>{/if}
			</div>
		{/if}
	</Card.Content>
</Card.Root>

{#if documents.length > 1}
	<nav class="mb-4 flex flex-wrap gap-2" aria-label="Dokumente dieses Vorgangs">
		{#each documents as document (document.id)}
			{@const Icon = typeIcons[document.type]}
			<Button
				size="sm"
				variant="outline"
				href="#dokument-{document.id}"
				onclick={() => (collapsed[document.id] = false)}
			>
				<Icon class="size-4" aria-hidden="true" />
				{documentLabel(document)}
				<span class="text-muted-foreground"
					>{STATUS_LABELS[displayStatus(document)] ?? document.status}</span
				>
			</Button>
		{/each}
	</nav>
{/if}

<div class="space-y-4">
	{#each documents as document (document.id)}
		<div id="dokument-{document.id}" class="scroll-mt-4">
			<DocumentCard
				{document}
				related={relatedOf(document)}
				pipelineHasOffer={liveOfType('offer')}
				pipelineHasInvoice={liveOfType('invoice')}
				collapsed={collapsed[document.id] ?? false}
				ontogglecollapsed={() => (collapsed[document.id] = !collapsed[document.id])}
				hasInvoice={data.documents.some(
					(d) =>
						d.type === 'invoice' && d.sourceDocumentId === document.id && d.status !== 'cancelled'
				)}
				pipelineId={data.pipeline.id}
				lines={data.extras[document.id]?.lines ?? []}
				payments={data.extras[document.id]?.payments ?? []}
				reminders={data.extras[document.id]?.reminders ?? []}
				clientEmail={data.client.email}
				onchange={() => invalidateAll()}
			/>
		</div>
	{:else}
		<div class="rounded-2xl border border-dashed border-border bg-card/60 px-6 py-14 text-center">
			<p class="font-medium">Noch kein Dokument</p>
		</div>
	{/each}
</div>

<section class="mt-8 rounded-2xl border border-dashed border-border bg-card/60 px-6 py-5">
	<h2 class="text-sm font-medium">Dokument zu diesem Vorgang hinzufügen</h2>
	<p class="mt-1 text-xs text-muted-foreground">
		Mit denselben Positionen erstellst du ein Dokument direkt auf der Offerte oder Rechnung, über
		ihre Aktionen. Hier beginnt es leer.
	</p>
	<div class="mt-3 flex flex-wrap gap-2">
		{#each ['offer', 'invoice', 'delivery_note'] as const as type (type)}
			<Button size="sm" variant="outline" disabled={adding} onclick={() => addDocument(type)}
				><Plus class="size-3.5" aria-hidden="true" /> {DOCUMENT_TYPE_LABELS[type]}</Button
			>
		{/each}
	</div>
</section>

<PipelineDialog
	bind:open={editing}
	pipeline={data.pipeline}
	clientName={data.client.name}
	clientLocked={hasFinalized}
	onsaved={() => invalidateAll()}
/>
