<script lang="ts">
	import { untrack } from 'svelte';
	import { invalidateAll } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { api, ApiError } from '$lib/api/client';
	import type { NumberSequence } from '$lib/api/types';
	import { DOCUMENT_TYPE_LABELS } from '$lib/format';
	import { previewNumber } from '$lib/settings/organisation-fields';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Label } from '$lib/components/ui/label';
	import * as Card from '$lib/components/ui/card';

	let { sequences }: { sequences: NumberSequence[] } = $props();

	type Draft = { prefix: string; pattern: string; yearly: boolean };

	const saved = $derived<Record<string, Draft>>(
		Object.fromEntries(
			sequences.map((s) => [
				s.id,
				{ prefix: s.prefix, pattern: s.pattern, yearly: s.year !== null }
			])
		)
	);
	// Seeded once: saving one card must not reset what is typed in the others.
	let drafts = $state<Record<string, Draft>>(untrack(() => ({ ...saved })));
	let busy = $state<string | null>(null);

	function isDirty(id: string): boolean {
		const draft = drafts[id];
		const stored = saved[id];
		return (
			!!draft &&
			!!stored &&
			(draft.prefix !== stored.prefix ||
				draft.pattern !== stored.pattern ||
				draft.yearly !== stored.yearly)
		);
	}

	async function save(seq: NumberSequence) {
		const draft = drafts[seq.id];
		if (!draft) return;
		busy = seq.id;
		try {
			await api.patch(`/organisation/number-sequences/${seq.id}`, draft);
			toast.success(`Nummernkreis ${DOCUMENT_TYPE_LABELS[seq.documentType]} gespeichert`);
			await invalidateAll();
			const stored = saved[seq.id];
			if (stored) drafts[seq.id] = { ...stored };
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Speichern fehlgeschlagen');
		} finally {
			busy = null;
		}
	}
</script>

<p class="mb-4 text-sm text-muted-foreground">
	Platzhalter: <code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{prefix}'}</code>,
	<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{year}'}</code>,
	<code class="rounded bg-muted px-1 py-0.5 font-mono text-xs">{'{n:3}'}</code> (Zähler mit Stellenzahl).
	Der Zähler selbst ist nicht editierbar; vergebene Nummern bleiben lückenlos nachvollziehbar.
</p>
<div class="grid gap-4 md:grid-cols-2">
	{#each sequences as seq (seq.id)}
		{@const draft = drafts[seq.id]}
		{#if draft}
			<Card.Root>
				<Card.Header>
					<Card.Title>{DOCUMENT_TYPE_LABELS[seq.documentType]}</Card.Title>
					<Card.Description
						>Nächste Nummer: <span class="font-mono text-foreground tabular-nums"
							>{previewNumber(seq, draft)}</span
						></Card.Description
					>
				</Card.Header>
				<Card.Content>
					<form
						class="grid gap-3"
						onsubmit={(e) => {
							e.preventDefault();
							void save(seq);
						}}
					>
						<div class="space-y-1.5">
							<Label for="prefix-{seq.id}">Präfix</Label><Input
								id="prefix-{seq.id}"
								bind:value={draft.prefix}
								maxlength={20}
							/>
						</div>
						<div class="space-y-1.5">
							<Label for="pattern-{seq.id}">Muster</Label>
							<Input id="pattern-{seq.id}" bind:value={draft.pattern} class="font-mono" />
						</div>
						<label class="flex items-center gap-2 text-sm"
							><input type="checkbox" bind:checked={draft.yearly} /> Zähler jedes Jahr neu beginnen</label
						>
						<Button
							type="submit"
							size="sm"
							variant="outline"
							class="justify-self-start"
							disabled={busy === seq.id || !isDirty(seq.id)}
							>{busy === seq.id ? 'Speichern …' : 'Speichern'}</Button
						>
					</form>
				</Card.Content>
			</Card.Root>
		{/if}
	{/each}
</div>
