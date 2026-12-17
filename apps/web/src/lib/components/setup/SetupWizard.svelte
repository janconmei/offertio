<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type {
		SetupWizardData,
		Member,
		NumberSequence,
		Organisation,
		SetupProgress,
		SetupStepId,
		SetupView,
		TextTemplate
	} from '$lib/api/types';
	import OffertioLogo from '$lib/components/layout/OffertioLogo.svelte';
	import SamplePreview from '$lib/components/setup/SamplePreview.svelte';
	import SetupSteps from '$lib/components/setup/SetupSteps.svelte';
	import StepCompany from '$lib/components/setup/StepCompany.svelte';
	import StepLogo from '$lib/components/setup/StepLogo.svelte';
	import StepPayment from '$lib/components/setup/StepPayment.svelte';
	import StepStart from '$lib/components/setup/StepStart.svelte';
	import StepTexts from '$lib/components/setup/StepTexts.svelte';
	import StepVat from '$lib/components/setup/StepVat.svelte';
	import StepWelcome from '$lib/components/setup/StepWelcome.svelte';
	import { Button } from '$lib/components/ui/button';
	import { createSamplePreview, type SamplePreviewState } from '$lib/setup/sample-preview';
	import { adjacentSetupStep, parseSetupStep, SETUP_STEPS } from '$lib/setup/steps';

	let { wizard, weiter }: { wizard: SetupWizardData; weiter: string } = $props();

	const initial = untrack(() => wizard);
	let organisation = $state<Organisation>(initial.organisation);
	let me = $state<Member>(initial.me);
	let sequences = $state<NumberSequence[]>(initial.sequences);
	let templates = $state<TextTemplate[]>(initial.templates);
	let progress = $state<SetupProgress>(initial.setup.progress);

	const step = $derived(
		parseSetupStep(page.url.searchParams.get('schritt'), initial.setup.progress.resumeStep)
	);
	const stepIndex = $derived(SETUP_STEPS.findIndex((s) => s.id === step));
	const previous = $derived(adjacentSetupStep(step, -1));
	const next = $derived(adjacentSetupStep(step, 1));

	const HEADINGS: Record<SetupStepId, { title: string; description: string }> = {
		willkommen: {
			title: 'Willkommen bei Offertio',
			description:
				'Schön, dass du da bist. Wir bringen dich in ein paar Minuten zu deiner ersten Rechnung.'
		},
		firma: {
			title: 'Deine Firma',
			description: 'Diese Angaben stehen auf jedem Dokument. Rechts siehst du sofort, wo.'
		},
		logo: {
			title: 'Dein Logo',
			description:
				'Mit Logo wirkt jedes Dokument gleich nach dir. Du kannst es auch später ergänzen.'
		},
		bezahlung: {
			title: 'Wie du bezahlt wirst',
			description: 'Mit IBAN und Zahlungsfrist entsteht der QR-Zahlteil deiner Rechnungen.'
		},
		mwst: {
			title: 'Mehrwertsteuer',
			description: 'Kurz und einfach: Musst du die MWST auf Rechnungen ausweisen oder nicht?'
		},
		texte: {
			title: 'Nummern und Texte',
			description: 'So sehen die Nummern und Standardtexte deiner Dokumente aus.'
		},
		loslegen: {
			title: 'Fast geschafft',
			description: 'Noch ein kurzer Blick, dann schreibst du dein erstes Dokument.'
		}
	};
	const heading = $derived(HEADINGS[step]);

	interface Step {
		flush: () => Promise<boolean>;
		/** Weiter on the texts step also stores untouched suggestions. */
		accept?: () => Promise<boolean>;
	}
	let active = $state<Step | undefined>();
	let headingEl = $state<HTMLElement | null>(null);
	let notice = $state<string | null>(null);
	let moving = $state(false);
	let finishing = $state(false);

	let previewState = $state<SamplePreviewState>({ status: 'idle', url: null });
	let inline = $state(false);
	const preview = createSamplePreview({
		fetchPdf: (signal) => fetch('/api/v1/organisation/sample-pdf', { signal }),
		createUrl: (blob) => URL.createObjectURL(blob),
		revokeUrl: (url) => URL.revokeObjectURL(url),
		onchange: (s) => (previewState = s)
	});

	onMount(() => {
		inline = matchMedia('(min-width: 1024px)').matches;
		if (inline) preview.refresh();
		return () => preview.dispose();
	});

	// A saved field and the sidebar state: re-read the progress, then let the preview follow.
	let progressGeneration = 0;
	async function refreshProgress() {
		if (inline) preview.refresh();
		const mine = ++progressGeneration;
		try {
			const view = await api.get<SetupView>('/organisation/setup');
			if (mine === progressGeneration) progress = view.progress;
		} catch {
			// The step marks stay as they were; saving itself already succeeded.
		}
	}

	function organisationSaved(updated: Organisation) {
		organisation = updated;
		void refreshProgress();
	}

	async function logoChanged() {
		try {
			const view = await api.get<{ organisation: Organisation }>('/organisation');
			organisation = view.organisation;
		} catch {
			// The preview below reloads from the server anyway.
		}
		void refreshProgress();
	}

	async function go(target: SetupStepId) {
		if (target === step || moving) return;
		moving = true;
		notice = null;
		try {
			// The way back to where the first login was headed must survive step changes.
			const url = new URL(page.url);
			url.searchParams.set('schritt', target);
			await goto(`/einrichten?${url.searchParams}`, { keepFocus: true });
		} finally {
			moving = false;
		}
	}

	async function advance() {
		if (!next) return;
		const ok = (await (active?.accept ? active.accept() : active?.flush())) ?? true;
		if (!ok) {
			notice =
				'Ein Feld stimmt noch nicht. Korrigiere es oder überspringe den Schritt, du kannst ihn später nachholen.';
			return;
		}
		await go(next);
	}

	async function back() {
		if (previous) await go(previous);
	}

	/** Skip a step: move on without requiring it, the step stays open. */
	async function skip() {
		if (!next) return;
		void active?.flush();
		await go(next);
	}

	async function selectStep(target: SetupStepId) {
		void active?.flush();
		await go(target);
	}

	/** Finishing and skipping the whole wizard both end here; a failed write must not trap anyone. */
	async function finish(target: string) {
		if (finishing) return;
		finishing = true;
		try {
			await active?.flush();
		} catch {
			// Saving failed visibly; finishing is still the user's choice.
		}
		try {
			await api.post('/organisation/setup/complete');
		} catch (e) {
			toast.error(
				e instanceof ApiError ? e.userMessage : 'Der Abschluss konnte nicht gespeichert werden.'
			);
		}
		await goto(target, { invalidateAll: true });
	}

	function openPdf() {
		window.open('/api/v1/organisation/sample-pdf', '_blank', 'noopener');
	}

	// Also covers the browser's back and forward buttons, which change the step without go().
	afterNavigate((navigation) => {
		notice = null;
		if (navigation.type !== 'enter') headingEl?.focus({ preventScroll: true });
	});
</script>

<div class="mx-auto w-full max-w-6xl px-4 py-5 md:px-10 md:py-8">
	<header class="mb-6 flex items-center justify-between gap-3">
		<OffertioLogo class="h-7 w-auto" />
		<Button variant="ghost" size="sm" disabled={finishing} onclick={() => finish(weiter)}
			>{progress.onboardingCompletedAt ? 'Schliessen' : 'Später einrichten'}</Button
		>
	</header>

	<main>
		<SetupSteps current={step} {progress} onselect={selectStep} />

		<p class="text-xs text-muted-foreground">Schritt {stepIndex + 1} von {SETUP_STEPS.length}</p>
		<h1 bind:this={headingEl} tabindex="-1" class="mb-1 text-xl font-semibold outline-none">
			{heading.title}
		</h1>
		<p class="mb-6 text-sm text-muted-foreground">{heading.description}</p>

		<div class="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)]">
			<div class="min-w-0 space-y-6">
				{#if step === 'willkommen'}
					<StepWelcome
						bind:this={active}
						{me}
						onsaved={(updated) => {
							me = updated;
							void refreshProgress();
						}}
					/>
				{:else if step === 'firma'}
					<StepCompany bind:this={active} {organisation} onsaved={organisationSaved} />
				{:else if step === 'logo'}
					<StepLogo bind:this={active} {organisation} onchanged={logoChanged} />
				{:else if step === 'bezahlung'}
					<StepPayment bind:this={active} {organisation} onsaved={organisationSaved} />
				{:else if step === 'mwst'}
					<StepVat bind:this={active} {organisation} onsaved={organisationSaved} />
				{:else if step === 'texte'}
					<StepTexts
						bind:this={active}
						{sequences}
						{templates}
						suggestions={initial.setup.suggestions}
						onsaved={(saved) => {
							sequences = saved.sequences;
							templates = saved.templates;
							void refreshProgress();
						}}
					/>
				{:else}
					<StepStart {progress} clients={wizard.clients} onfinish={finish} />
				{/if}

				{#if notice}<p class="text-sm text-warning-ink" role="alert">{notice}</p>{/if}

				<div class="flex flex-wrap items-center gap-2">
					{#if previous}
						<Button type="button" variant="outline" disabled={moving} onclick={back}>Zurück</Button>
					{/if}
					{#if next}
						<Button type="button" disabled={moving} onclick={advance}>Weiter</Button>
						<Button type="button" variant="ghost" disabled={moving} onclick={skip}
							>Überspringen</Button
						>
					{:else}
						<Button
							type="button"
							variant="ghost"
							disabled={finishing}
							onclick={() => finish(weiter)}
							>{weiter === '/' ? 'Zum Dashboard' : 'Zurück zur App'}</Button
						>
					{/if}
					<Button type="button" variant="outline" class="ml-auto lg:hidden" onclick={openPdf}
						>Vorschau</Button
					>
				</div>
			</div>

			<aside class="hidden lg:block" aria-label="Vorschau des Dokuments">
				<div class="lg:sticky lg:top-6">
					<SamplePreview preview={previewState} />
				</div>
			</aside>
		</div>
	</main>
</div>
