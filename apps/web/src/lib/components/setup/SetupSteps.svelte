<script lang="ts">
	import type { SetupProgress, SetupStepId } from '$lib/api/types';
	import { SETUP_STEPS, setupStepStates } from '$lib/setup/steps';
	import { Check } from '@lucide/svelte';

	let {
		current,
		progress,
		onselect
	}: {
		current: SetupStepId;
		progress: SetupProgress;
		onselect: (step: SetupStepId) => void;
	} = $props();

	const states = $derived(setupStepStates(current, progress));
	const position = $derived(SETUP_STEPS.findIndex((s) => s.id === current) + 1);
</script>

<nav aria-label="Schritte" class="mb-6">
	<ol class="grid grid-cols-7 gap-1">
		{#each states as step, index (step.id)}
			<li>
				<button
					type="button"
					aria-current={step.state === 'current' ? 'step' : undefined}
					onclick={() => onselect(step.id)}
					class="flex min-h-11 w-full flex-col items-center gap-1 rounded-xl px-0.5 py-1.5 text-xs transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 enabled:hover:bg-accent sm:text-sm {step.state ===
					'current'
						? 'font-medium text-foreground'
						: 'text-muted-foreground'}"
				>
					<span
						aria-hidden="true"
						class="flex size-7 items-center justify-center rounded-full border text-xs font-medium tabular-nums {step.state ===
						'current'
							? 'border-primary bg-primary text-primary-foreground'
							: step.state === 'done'
								? 'border-transparent bg-accent text-accent-foreground [&_svg]:text-primary'
								: step.required
									? 'border-warning/60'
									: 'border-input'}"
					>
						{#if step.state === 'done'}<Check class="size-3.5" />{:else}{index + 1}{/if}
					</span>
					<span class="sr-only">Schritt {index + 1}:</span>
					<span class="hidden max-w-full truncate sm:block">{step.label}</span>
					<span class="sr-only sm:hidden">{step.label}</span>
					<span class="sr-only"
						>{step.state === 'current'
							? ', aktueller Schritt'
							: step.state === 'done'
								? ', erledigt'
								: step.required
									? ', noch offen'
									: ''}</span
					>
				</button>
			</li>
		{/each}
	</ol>
	<div class="mt-2 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
		<div
			class="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
			style="width: {(position / SETUP_STEPS.length) * 100}%"
		></div>
	</div>
</nav>
