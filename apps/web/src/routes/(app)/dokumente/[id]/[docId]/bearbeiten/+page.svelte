<script lang="ts">
	import { untrack } from 'svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { DOCUMENT_TYPE_LABELS } from '$lib/format';
	import { DraftForm } from '$lib/documents/draft-form.svelte';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import LineEditor from '$lib/components/documents/LineEditor.svelte';
	import TimeImportDialog from '$lib/components/documents/TimeImportDialog.svelte';
	import DraftSaveStatus from '$lib/components/documents/DraftSaveStatus.svelte';
	import DraftDetails from '$lib/components/documents/DraftDetails.svelte';
	import DraftTexts from '$lib/components/documents/DraftTexts.svelte';
	import DraftTotals from '$lib/components/documents/DraftTotals.svelte';
	import PipelineDialog from '$lib/components/documents/PipelineDialog.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';

	let { data } = $props();
	const form = new DraftForm(untrack(() => data));
	form.guardLeaving();

	let timeOpen = $state(false);
	let pipelineOpen = $state(false);

	async function finalize() {
		if (await form.finalize()) await goto(`/dokumente/${data.pipeline.id}`);
	}
</script>

<svelte:head
	><title>{DOCUMENT_TYPE_LABELS[form.document.type]} bearbeiten – Offertio</title></svelte:head
>

<PageHeader title="{DOCUMENT_TYPE_LABELS[form.document.type]} bearbeiten">
	{#snippet meta()}
		<span class="wrap-anywhere">{data.pipeline.title} · {data.client.name}</span>
		<Button size="xs" variant="ghost" class="-ml-1" onclick={() => (pipelineOpen = true)}
			>Titel oder Kunde ändern</Button
		>
	{/snippet}
	{#snippet actions()}
		<DraftSaveStatus {form} />
		<Button variant="ghost" class="max-sm:px-2" href="/dokumente/{data.pipeline.id}"
			>Zum Vorgang</Button
		>
		<Button variant="outline" onclick={form.preview}>Vorschau</Button>
		<Button onclick={finalize} disabled={form.finalizing || form.lines.length === 0}
			>{form.finalizing ? 'Finalisieren …' : 'Finalisieren'}</Button
		>
	{/snippet}
</PageHeader>

<!-- Below xl the column wrappers dissolve so the cards can reorder: total right after the lines. -->
<div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
	<div class="contents xl:block xl:space-y-6">
		<Card.Root class="order-1">
			<Card.Header><Card.Title>Positionen</Card.Title></Card.Header>
			<Card.Content>
				<LineEditor
					bind:lines={form.lines}
					catalog={data.catalog}
					priced={form.priced}
					withVat={form.withVat}
					defaultVatRate={data.organisation.defaultVatRate}
					markIncomplete={form.blocked}
					ontimeimport={form.document.type !== 'delivery_note' && data.projects.length > 0
						? () => (timeOpen = true)
						: undefined}
					onsavetocatalog={(line) => form.saveLineToCatalog(line, data.organisation.defaultVatRate)}
					onchange={form.markDirty}
				/>
				{#if form.saveProblem}
					<p role="alert" class="mt-3 text-sm text-destructive-ink">{form.saveProblem}</p>
				{/if}
			</Card.Content>
		</Card.Root>

		<Card.Root class="order-4">
			<Card.Header><Card.Title>Texte</Card.Title></Card.Header>
			<Card.Content class="grid gap-4"
				><DraftTexts {form} standards={data.standards} /></Card.Content
			>
		</Card.Root>
	</div>

	<div class="contents xl:sticky xl:top-6 xl:block xl:space-y-6 xl:self-start">
		<Card.Root class="order-3">
			<Card.Header><Card.Title>Details</Card.Title></Card.Header>
			<Card.Content class="grid gap-4"><DraftDetails {form} /></Card.Content>
		</Card.Root>

		{#if form.priced}
			<Card.Root class="order-2">
				<Card.Header><Card.Title>Total</Card.Title></Card.Header>
				<Card.Content><DraftTotals {form} /></Card.Content>
			</Card.Root>
		{/if}
	</div>
</div>

<PipelineDialog
	bind:open={pipelineOpen}
	pipeline={data.pipeline}
	clientName={data.client.name}
	clientLocked={data.clientLocked}
	onsaved={() => invalidateAll()}
/>

<TimeImportDialog
	bind:open={timeOpen}
	documentId={form.document.id}
	projects={data.projects}
	onimported={form.onTimeImported}
/>
