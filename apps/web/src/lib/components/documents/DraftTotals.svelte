<script lang="ts">
	import type { DraftForm } from '$lib/documents/draft-form.svelte';
	import { chf } from '$lib/format';

	let { form }: { form: DraftForm } = $props();
	const document = $derived(form.document);
</script>

<dl class="space-y-1 text-sm tabular-nums">
	<div class="flex justify-between">
		<dt>Zwischentotal</dt>
		<dd>{chf(document.subtotal)}</dd>
	</div>
	{#if document.discountAmount !== 0}
		<div class="flex justify-between text-destructive-ink">
			<dt>{document.discountName || 'Rabatt'} {document.discountPct ?? ''}%</dt>
			<dd>-{chf(document.discountAmount)}</dd>
		</div>
	{/if}
	{#each document.vatBreakdown as entry (entry.rate)}
		<div class="flex justify-between text-muted-foreground">
			<dt>MWST {entry.rate}% auf {chf(entry.base)}</dt>
			<dd>{chf(entry.amount)}</dd>
		</div>
	{/each}
	{#if document.roundingAmount !== 0}
		<div class="flex justify-between text-muted-foreground">
			<dt>Rundung</dt>
			<dd>{chf(document.roundingAmount)}</dd>
		</div>
	{/if}
	<div class="flex justify-between border-t pt-2 text-base font-semibold">
		<dt>{form.withVat ? 'Total inkl. MWST' : 'Total'}</dt>
		<dd>{chf(document.total)}</dd>
	</div>
</dl>
{#if form.saveState !== 'saved'}<p class="mt-2 text-xs text-muted-foreground">
		Summen werden nach dem Speichern aktualisiert.
	</p>{/if}
