<script lang="ts">
	import type { SetupProgress } from '$lib/api/types';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { setupStepPath } from '$lib/setup/steps';
	import { Check, ChevronRight } from '@lucide/svelte';

	let { progress }: { progress: SetupProgress } = $props();
	const nextStep = $derived(progress.items.find((i) => !i.done)?.step ?? progress.resumeStep);
</script>

<Card.Root class="mb-6">
	<Card.Header>
		<Card.Title>Noch nicht bereit zum Verrechnen</Card.Title>
		<Card.Description>
			{progress.done} von {progress.total} Angaben sind erfasst. Danach kannst du korrekte QR-Rechnungen
			schreiben.
		</Card.Description>
		<Card.Action>
			<Button size="sm" href={setupStepPath(nextStep)}>Einrichtung fortsetzen</Button>
		</Card.Action>
	</Card.Header>
	<Card.Content>
		<div
			class="mb-4 h-1.5 overflow-hidden rounded-full bg-muted"
			role="progressbar"
			aria-label="Fortschritt der Einrichtung"
			aria-valuemin={0}
			aria-valuemax={progress.total}
			aria-valuenow={progress.done}
		>
			<div
				class="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
				style="width: {progress.total === 0 ? 0 : (progress.done / progress.total) * 100}%"
			></div>
		</div>
		<ul class="divide-y divide-border text-sm">
			{#each progress.items as item (item.id)}
				<li>
					<a
						href={setupStepPath(item.step)}
						class="-mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/50"
					>
						{#if item.done}
							<Check class="size-4 shrink-0 text-success-ink" aria-hidden="true" />
						{:else}
							<span class="size-4 shrink-0 rounded-full border-2 border-input" aria-hidden="true"
							></span>
						{/if}
						<span class="flex-1 {item.done ? 'text-muted-foreground' : 'font-medium'}"
							>{item.label}<span class="sr-only">{item.done ? ', erfasst' : ', fehlt noch'}</span
							></span
						>
						<ChevronRight class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					</a>
				</li>
			{/each}
		</ul>
	</Card.Content>
</Card.Root>
