<script lang="ts">
	import {
		stepStates,
		WIZARD_STEPS,
		type WizardDraft,
		type WizardStepId
	} from '$lib/documents/wizard';
	import { Check } from '@lucide/svelte';

	let {
		current,
		draft,
		onselect
	}: {
		current: WizardStepId;
		/** Null while the document does not exist yet. */
		draft: WizardDraft | null;
		onselect?: (step: WizardStepId) => void;
	} = $props();

	const states = $derived(stepStates(current, draft));
	const position = $derived(WIZARD_STEPS.findIndex((s) => s.id === current) + 1);
	const srStatus = {
		done: ', erledigt',
		current: ', aktueller Schritt',
		open: '',
		locked: ', noch nicht verfügbar'
	};
</script>

<nav aria-label="Schritte" class="mb-6">
	<ol class="grid grid-cols-4 gap-1">
		{#each states as step, index (step.id)}
			<li>
				<button
					type="button"
					disabled={step.status === 'locked'}
					aria-current={step.status === 'current' ? 'step' : undefined}
					onclick={() => onselect?.(step.id)}
					class="flex min-h-11 w-full flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:bg-accent disabled:cursor-not-allowed sm:text-sm {step.status ===
					'current'
						? 'font-medium text-foreground'
						: 'text-muted-foreground'}"
				>
					<span
						aria-hidden="true"
						class="flex size-7 items-center justify-center rounded-full border text-xs font-medium tabular-nums {step.status ===
						'current'
							? 'border-primary bg-primary text-primary-foreground'
							: step.status === 'done'
								? 'border-transparent bg-accent text-accent-foreground [&_svg]:text-primary'
								: step.status === 'locked'
									? 'border-input opacity-60'
									: 'border-input'}"
					>
						{#if step.status === 'done'}<Check class="size-3.5" />{:else}{index + 1}{/if}
					</span>
					<span class="sr-only">Schritt {index + 1}:</span>
					<span class="max-w-full truncate">{step.label}</span>
					<span class="sr-only">{srStatus[step.status]}</span>
				</button>
			</li>
		{/each}
	</ol>
	<div class="mt-2 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
		<div
			class="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
			style="width: {(position / WIZARD_STEPS.length) * 100}%"
		></div>
	</div>
</nav>
