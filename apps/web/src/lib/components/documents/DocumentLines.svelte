<script lang="ts">
	import type { ApiDocument, DocumentLine } from '$lib/api/types';
	import { chf, documentLabel, quantity, UNIT_LABELS } from '$lib/format';
	import * as Table from '$lib/components/ui/table';
	import { ChevronRight } from '@lucide/svelte';
	import { documentTotalsRows } from './document-totals';

	let { document, lines }: { document: ApiDocument; lines: DocumentLine[] } = $props();

	const priced = $derived(document.type !== 'delivery_note');
	const totals = $derived(documentTotalsRows(document));
	const amountOf = (line: DocumentLine) =>
		`${quantity(line.quantity)} ${UNIT_LABELS[line.unit] ?? line.unit}`;
	const narrowDetails = (line: DocumentLine) =>
		[
			line.unitPrice === null ? amountOf(line) : `${amountOf(line)} × ${chf(line.unitPrice)}`,
			document.vatEnabled ? `MWST ${line.vatRate}%` : null
		]
			.filter(Boolean)
			.join(' · ');
	const toneClass = {
		plain: '',
		discount: 'text-destructive-ink',
		muted: 'text-muted-foreground',
		total: 'mt-1.5 border-t border-border pt-1.5 font-semibold'
	} as const;
	/** Columns follow the card's own width, which changes with the sidebar. */
	const wideCell = 'hidden @lg:table-cell';
</script>

<details class="group @container">
	<summary
		class="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
	>
		<ChevronRight
			class="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
			aria-hidden="true"
		/>
		{lines.length === 1 ? '1 Position' : `${lines.length} Positionen`}
	</summary>

	<div class="mt-2">
		<Table.Root>
			<caption class="sr-only">Positionen von {documentLabel(document)}</caption>
			<Table.Header>
				<Table.Row class="hover:bg-transparent">
					<Table.Head scope="col" class="{wideCell} w-8 pl-0">Nr.</Table.Head>
					<Table.Head scope="col" class="pl-0 @lg:pl-3">Position</Table.Head>
					{#if priced}
						<Table.Head scope="col" class="{wideCell} text-right">Menge</Table.Head>
						<Table.Head scope="col" class="{wideCell} text-right">Preis</Table.Head>
						{#if document.vatEnabled}
							<Table.Head scope="col" class="{wideCell} text-right">MWST</Table.Head>
						{/if}
						<Table.Head scope="col" class="pr-0 text-right">Total</Table.Head>
					{:else}
						<Table.Head scope="col" class="pr-0 text-right">Menge</Table.Head>
					{/if}
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each lines as line (line.id)}
					<Table.Row class="hover:bg-transparent">
						<Table.Cell class="{wideCell} pl-0 align-top text-muted-foreground tabular-nums"
							>{line.position}</Table.Cell
						>
						<Table.Cell class="w-full pl-0 align-top wrap-anywhere whitespace-normal @lg:pl-3">
							<span class="font-medium">{line.name}</span>
							{#if line.description}
								<span class="block text-xs whitespace-pre-line text-muted-foreground"
									>{line.description}</span
								>
							{/if}
							{#if priced}
								<span class="block text-xs text-muted-foreground tabular-nums @lg:hidden"
									>{narrowDetails(line)}</span
								>
							{/if}
							{#if line.discountPct}
								<span class="block text-xs text-destructive-ink tabular-nums"
									>Rabatt {line.discountPct}%</span
								>
							{/if}
						</Table.Cell>
						{#if priced}
							<Table.Cell class="{wideCell} text-right align-top tabular-nums"
								>{amountOf(line)}</Table.Cell
							>
							<Table.Cell class="{wideCell} text-right align-top tabular-nums"
								>{line.unitPrice === null ? '' : chf(line.unitPrice)}</Table.Cell
							>
							{#if document.vatEnabled}
								<Table.Cell
									class="{wideCell} text-right align-top text-muted-foreground tabular-nums"
									>{line.vatRate}%</Table.Cell
								>
							{/if}
							<Table.Cell class="pr-0 text-right align-top font-medium tabular-nums"
								>{chf(line.lineTotal)}</Table.Cell
							>
						{:else}
							<Table.Cell class="pr-0 text-right align-top tabular-nums"
								>{amountOf(line)}</Table.Cell
							>
						{/if}
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>

		{#if totals.length > 0}
			<dl class="mt-2 ml-auto max-w-xs space-y-1 border-t border-border pt-2 text-sm tabular-nums">
				{#each totals as row (row.key)}
					<div class="flex justify-between gap-4 {toneClass[row.tone]}">
						<dt class="min-w-0 wrap-anywhere">{row.label}</dt>
						<dd class="whitespace-nowrap">{chf(row.amount)}</dd>
					</div>
				{/each}
			</dl>
		{/if}
	</div>
</details>
