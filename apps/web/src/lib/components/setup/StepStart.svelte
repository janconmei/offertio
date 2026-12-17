<script lang="ts">
	import { tick } from 'svelte';
	import type { Client, SetupProgress, SetupStepId } from '$lib/api/types';
	import ClientForm from '$lib/components/clients/ClientForm.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Card from '$lib/components/ui/card';
	import { setupStepPath } from '$lib/setup/steps';
	import { Check, CircleAlert, ChevronRight } from '@lucide/svelte';

	let {
		progress,
		clients,
		onfinish
	}: {
		progress: SetupProgress;
		clients: Client[];
		onfinish: (target: string) => void | Promise<void>;
	} = $props();

	const openOptional = $derived(
		progress.steps.filter(
			(s) => s.status === 'open' && !s.required && (s.id === 'logo' || s.id === 'texte')
		)
	);
	const optionalLabels: Partial<Record<SetupStepId, string>> = {
		logo: 'Noch kein Logo',
		texte: 'Texte noch nicht gespeichert'
	};
	const stepHref = (step: SetupStepId) => setupStepPath(step);

	let addingClient = $state(false);
	async function openClientForm() {
		addingClient = true;
		await tick();
		document.getElementById('name')?.focus();
	}
	const firstDocumentHref = (clientId?: string) =>
		clientId ? `/dokumente/neu?kunde=${clientId}&typ=invoice` : '/dokumente/neu?typ=invoice';
</script>

<div class="space-y-6">
	<Card.Root>
		<Card.Header>
			<Card.Title>
				{progress.complete
					? 'Alles Wichtige ist da'
					: `Noch ${progress.total - progress.done} ${progress.total - progress.done === 1 ? 'Angabe' : 'Angaben'} offen`}
			</Card.Title>
			<Card.Description>
				{progress.complete
					? 'Du kannst jetzt deine erste Rechnung schreiben.'
					: 'Ohne diese Angaben lässt sich kein Dokument finalisieren. Du kannst sie auch später ergänzen.'}
			</Card.Description>
		</Card.Header>
		<Card.Content>
			<ul class="divide-y divide-border text-sm">
				{#each progress.items as item (item.id)}
					<li>
						<a
							href={stepHref(item.step)}
							class="-mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-muted/50"
						>
							{#if item.done}
								<Check class="size-4 shrink-0 text-success-ink" aria-hidden="true" />
							{:else}
								<CircleAlert class="size-4 shrink-0 text-warning-ink" aria-hidden="true" />
							{/if}
							<span class="flex-1 {item.done ? 'text-muted-foreground' : 'font-medium'}"
								>{item.label}<span class="sr-only">{item.done ? ', erfasst' : ', fehlt noch'}</span
								></span
							>
							<ChevronRight class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
						</a>
					</li>
				{/each}
				{#each openOptional as step (step.id)}
					<li>
						<a
							href={stepHref(step.id)}
							class="-mx-2 flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 text-muted-foreground transition-colors hover:bg-muted/50"
						>
							<span class="size-4 shrink-0 rounded-full border-2 border-input" aria-hidden="true"
							></span>
							<span class="flex-1"
								>{optionalLabels[step.id]} <span class="text-xs">(optional)</span></span
							>
							<ChevronRight class="size-4 shrink-0" aria-hidden="true" />
						</a>
					</li>
				{/each}
			</ul>
		</Card.Content>
	</Card.Root>

	{#if clients.length > 0}
		<Card.Root>
			<Card.Header>
				<Card.Title>Dein erstes Dokument</Card.Title>
				<Card.Description>Weiter geht es im Assistenten für neue Dokumente.</Card.Description>
			</Card.Header>
			<Card.Content>
				<Button onclick={() => onfinish(firstDocumentHref())}>Erstes Dokument erstellen</Button>
			</Card.Content>
		</Card.Root>
	{:else if addingClient}
		<div>
			<h2 class="mb-1 text-lg font-semibold">Dein erster Kunde</h2>
			<p class="mb-4 text-sm text-muted-foreground">
				Erfasse einen echten Kunden. Danach geht es im Assistenten direkt mit dem ersten Dokument
				weiter.
			</p>
			<ClientForm
				onsaved={(created) => onfinish(firstDocumentHref(created.id))}
				oncancel={() => (addingClient = false)}
			/>
		</div>
	{:else}
		<Card.Root>
			<Card.Header>
				<Card.Title>Dein erster Kunde</Card.Title>
				<Card.Description
					>Erfasse einen echten Kunden, dann schreibst du gleich dein erstes Dokument.</Card.Description
				>
			</Card.Header>
			<Card.Content>
				<Button onclick={openClientForm}>Ersten Kunden erfassen</Button>
			</Card.Content>
		</Card.Root>
	{/if}
</div>
