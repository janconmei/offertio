<script lang="ts">
	import { untrack } from 'svelte';
	import { afterNavigate, goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { date, DOCUMENT_TYPE_LABELS } from '$lib/format';
	import { DraftForm } from '$lib/documents/draft-form.svelte';
	import {
		adjacentStep,
		parseWizardStep,
		resolveStep,
		stepIssues,
		WIZARD_STEPS,
		type WizardStepId
	} from '$lib/documents/wizard';
	import PageHeader from '$lib/components/layout/PageHeader.svelte';
	import LineEditor from '$lib/components/documents/LineEditor.svelte';
	import TimeImportDialog from '$lib/components/documents/TimeImportDialog.svelte';
	import DraftSaveStatus from '$lib/components/documents/DraftSaveStatus.svelte';
	import DraftDetails from '$lib/components/documents/DraftDetails.svelte';
	import DraftTexts from '$lib/components/documents/DraftTexts.svelte';
	import DraftTotals from '$lib/components/documents/DraftTotals.svelte';
	import DraftPdfPreview from '$lib/components/documents/DraftPdfPreview.svelte';
	import WizardSteps from '$lib/components/documents/WizardSteps.svelte';
	import PipelineDialog from '$lib/components/documents/PipelineDialog.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';

	let { data } = $props();
	// One form across all steps: leaving a step keeps everything typed into it.
	const form = new DraftForm(untrack(() => data));
	form.guardLeaving();

	const step = $derived(resolveStep(parseWizardStep(page.url.searchParams.get('schritt')), form));
	const stepIndex = $derived(WIZARD_STEPS.findIndex((s) => s.id === step));
	const stepLabel = $derived(WIZARD_STEPS[stepIndex]!.label);
	const previous = $derived(adjacentStep(step, -1));
	const next = $derived(adjacentStep(step, 1));
	const nextLabels: Partial<Record<WizardStepId, string>> = {
		positionen: 'Weiter zu den Positionen',
		details: 'Weiter zu den Details',
		vorschau: 'Weiter zur Vorschau'
	};
	const typeLabel = $derived(DOCUMENT_TYPE_LABELS[form.document.type]);
	const vorgang = $derived(`/dokumente/${data.pipeline.id}`);

	let attempted = $state(false);
	let moving = $state(false);
	let timeOpen = $state(false);
	let pipelineOpen = $state(false);
	let heading = $state<HTMLElement | null>(null);
	const issues = $derived(attempted ? stepIssues(step, form) : []);

	// Also covers the browser's back and forward buttons, which change the step without go().
	afterNavigate((navigation) => {
		attempted = false;
		if (navigation.type !== 'enter') heading?.focus({ preventScroll: true });
	});

	async function go(target: WizardStepId) {
		if (target === step || moving) return;
		moving = true;
		try {
			// The preview shows what is stored, so everything must be stored first.
			if (target === 'vorschau' && !(await form.flush())) return;
			await goto(`${page.url.pathname}?schritt=${target}`, { keepFocus: true });
		} finally {
			moving = false;
		}
	}

	function advance() {
		if (!next) return;
		attempted = true;
		if (stepIssues(step, form).length === 0) void go(next);
	}

	async function finalize() {
		if (await form.finalize()) await goto(vorgang);
	}

	// Arriving at the preview through the browser's history can leave an edit unsaved.
	$effect(() => {
		if (step === 'vorschau' && form.saveState === 'dirty') untrack(() => void form.flush());
	});
</script>

<svelte:head><title>{typeLabel} erstellen – Offertio</title></svelte:head>

<PageHeader title="{typeLabel} erstellen" description="{data.pipeline.title} · {data.client.name}">
	{#snippet actions()}
		<DraftSaveStatus {form} />
		<Button variant="ghost" class="max-sm:px-2" href={vorgang}>Zum Vorgang</Button>
	{/snippet}
</PageHeader>

<WizardSteps current={step} draft={form} onselect={go} />

<p class="text-xs text-muted-foreground">Schritt {stepIndex + 1} von {WIZARD_STEPS.length}</p>
<h2 bind:this={heading} tabindex="-1" class="mb-4 text-lg font-semibold outline-none">
	{stepLabel}
</h2>

{#snippet basicsSummary()}
	<dl class="grid gap-3 text-sm">
		<div>
			<dt class="text-muted-foreground">Dokumenttyp</dt>
			<dd class="font-medium">{typeLabel}</dd>
		</div>
		<div>
			<dt class="text-muted-foreground">Kunde</dt>
			<dd class="font-medium break-words">{data.client.name}</dd>
		</div>
		<div>
			<dt class="text-muted-foreground">Titel des Vorgangs</dt>
			<dd class="font-medium break-words">{data.pipeline.title}</dd>
		</div>
	</dl>
{/snippet}

{#if step === 'grundlagen'}
	<Card.Root class="max-w-xl">
		<Card.Content class="space-y-4">
			{@render basicsSummary()}
			<Button size="sm" variant="outline" onclick={() => (pipelineOpen = true)}
				>Titel oder Kunde ändern</Button
			>
			<p class="text-sm text-muted-foreground">
				Der Typ steht fest, seit der Entwurf angelegt ist. Passt er nicht, lässt sich der Entwurf <a
					href={vorgang}
					class="font-medium text-foreground underline underline-offset-3">im Vorgang</a
				> löschen und ein neues Dokument beginnen.
			</p>
		</Card.Content>
	</Card.Root>
{:else if step === 'positionen'}
	<div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
		<Card.Root class="min-w-0">
			<Card.Header><Card.Title>Positionen</Card.Title></Card.Header>
			<Card.Content>
				<LineEditor
					bind:lines={form.lines}
					catalog={data.catalog}
					priced={form.priced}
					withVat={form.withVat}
					defaultVatRate={data.organisation.defaultVatRate}
					markIncomplete={form.blocked || attempted}
					ontimeimport={form.document.type !== 'delivery_note' && data.projects.length > 0
						? () => (timeOpen = true)
						: undefined}
					onsavetocatalog={(line) => form.saveLineToCatalog(line, data.organisation.defaultVatRate)}
					onchange={form.markDirty}
				/>
			</Card.Content>
		</Card.Root>
		{#if form.priced}
			<Card.Root class="xl:sticky xl:top-6 xl:self-start">
				<Card.Header><Card.Title>Total</Card.Title></Card.Header>
				<Card.Content><DraftTotals {form} /></Card.Content>
			</Card.Root>
		{/if}
	</div>
{:else if step === 'details'}
	<div class="grid gap-6 lg:grid-cols-2">
		<Card.Root class="lg:self-start">
			<Card.Header><Card.Title>Details</Card.Title></Card.Header>
			<Card.Content class="grid gap-4"><DraftDetails {form} /></Card.Content>
		</Card.Root>
		<Card.Root>
			<Card.Header><Card.Title>Texte</Card.Title></Card.Header>
			<Card.Content class="grid gap-4"
				><DraftTexts {form} standards={data.standards} /></Card.Content
			>
		</Card.Root>
	</div>
{:else}
	<div class="grid gap-6 xl:grid-cols-[minmax(0,1fr)_18rem]">
		<Card.Root class="min-w-0">
			<Card.Header><Card.Title>PDF-Vorschau</Card.Title></Card.Header>
			<Card.Content>
				{#if form.saveState === 'saved'}
					<!-- Every saved version renders anew. -->
					{#key form.document.updatedAt}
						<DraftPdfPreview url={form.pdfUrl} onopen={form.preview} />
					{/key}
				{:else}
					<p role="status" class="text-sm text-muted-foreground">
						Die Vorschau erscheint, sobald alles gespeichert ist.
					</p>
				{/if}
			</Card.Content>
		</Card.Root>
		<div class="space-y-6 xl:sticky xl:top-6 xl:self-start">
			<Card.Root>
				<Card.Content class="space-y-4">
					{@render basicsSummary()}
					<div class="text-sm">
						<p class="text-muted-foreground">Datum</p>
						<p class="font-medium">{date(form.document.issueDate)}</p>
					</div>
				</Card.Content>
			</Card.Root>
			{#if form.priced}
				<Card.Root>
					<Card.Header><Card.Title>Total</Card.Title></Card.Header>
					<Card.Content><DraftTotals {form} /></Card.Content>
				</Card.Root>
			{/if}
			<p class="text-sm text-muted-foreground">
				Der Entwurf ist gespeichert und hat noch keine Nummer. Erst beim Finalisieren erhält er eine
				Nummer und lässt sich danach nicht mehr ändern.
			</p>
		</div>
	</div>
{/if}

<div class="mt-6 space-y-3">
	{#if issues.length > 0}
		<ul role="alert" class="space-y-1 text-sm text-destructive-ink">
			{#each issues as issue (issue)}<li>{issue}</li>{/each}
		</ul>
	{:else if form.saveProblem}
		<p role="alert" class="text-sm text-destructive-ink">{form.saveProblem}</p>
	{/if}

	<div class="flex flex-wrap items-center justify-between gap-2">
		{#if previous}
			<Button variant="outline" onclick={() => go(previous)}>Zurück</Button>
		{/if}
		{#if next}
			<Button class="ml-auto" onclick={advance} disabled={moving}>{nextLabels[next]}</Button>
		{:else}
			<div class="ml-auto flex flex-wrap items-center gap-2">
				<Button variant="ghost" href={vorgang}>Als Entwurf behalten</Button>
				<Button onclick={finalize} disabled={form.finalizing || form.lines.length === 0}
					>{form.finalizing ? 'Finalisieren …' : 'Finalisieren'}</Button
				>
			</div>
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
