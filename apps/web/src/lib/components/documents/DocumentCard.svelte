<script lang="ts">
	import { goto } from '$app/navigation';
	import { toast } from 'svelte-sonner';
	import { confirmDialog } from '$lib/confirm/confirm.svelte';
	import { api, ApiError } from '$lib/api/client';
	import type {
		ApiDocument,
		DocumentLine,
		DocumentWithLines,
		Payment,
		Reminder
	} from '$lib/api/types';
	import {
		chf,
		date,
		dateTime,
		displayStatus,
		documentLabel,
		formatQrReference,
		paymentPercent,
		PAYMENT_METHOD_LABELS,
		REMINDER_LEVEL_LABELS,
		STATUS_LABELS,
		STATUS_VARIANT
	} from '$lib/format';
	import { Button } from '$lib/components/ui/button';
	import { Badge } from '$lib/components/ui/badge';
	import * as Card from '$lib/components/ui/card';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { RichTextView } from '$lib/components/ui/rich-text';
	import { ChevronDown, ChevronRight, MoreHorizontal } from '@lucide/svelte';
	import DocumentLines from './DocumentLines.svelte';
	import { documentTimeline } from './document-timeline';
	import { showFinalizeError } from '$lib/setup/finalize-hint';
	import PaymentDialog from './PaymentDialog.svelte';
	import ReminderDialog from './ReminderDialog.svelte';
	import SendMailDialog from './SendMailDialog.svelte';

	let {
		document,
		related = null,
		hasInvoice = false,
		pipelineHasOffer = true,
		pipelineHasInvoice = true,
		collapsed = false,
		ontogglecollapsed,
		pipelineId,
		lines = [],
		payments = [],
		reminders = [],
		clientEmail = null,
		onchange
	}: {
		document: ApiDocument;
		/** The offer this was derived from, or the invoice a credit note corrects. */
		related?: ApiDocument | null;
		/** An offer already turned into an invoice: creating one is no longer the next step. */
		hasInvoice?: boolean;
		/** Whether the Vorgang already has a live offer or invoice; a copy is offered only if not. */
		pipelineHasOffer?: boolean;
		pipelineHasInvoice?: boolean;
		collapsed?: boolean;
		ontogglecollapsed?: () => void;
		pipelineId: string;
		lines?: DocumentLine[];
		payments?: Payment[];
		reminders?: Reminder[];
		clientEmail?: string | null;
		onchange: () => void | Promise<void>;
	} = $props();

	let mailOpen = $state(false);
	let mail = $state<{ path: string; title: string }>({ path: '', title: '' });
	function openMail(path: string, title: string) {
		mail = { path, title };
		mailOpen = true;
	}

	let busy = $state<string | null>(null);
	let paymentOpen = $state(false);
	let reminderOpen = $state(false);

	const status = $derived(displayStatus(document));
	const isDraft = $derived(document.status === 'draft');
	const paid = $derived(payments.reduce((sum, p) => sum + p.amount, 0));
	const outstanding = $derived(document.total - paid);
	const pdfHref = $derived(`/api/v1/documents/${document.id}/pdf`);
	const isIssuedInvoice = $derived(
		document.type === 'invoice' && !isDraft && document.status !== 'cancelled'
	);
	const isOpenInvoice = $derived(isIssuedInvoice && outstanding > 0);
	const canRemind = $derived(status === 'overdue' && reminders.length < 3);
	const pending = (key: string, text: string) => (busy === key ? `${text} …` : text);
	const percentPaid = $derived(paymentPercent(paid, document.total));
	const timeline = $derived(documentTimeline(document));
	const qrReference = $derived(
		document.type === 'invoice' &&
			document.qrReference &&
			(document.qrReferenceType === 'QRR' || document.qrReferenceType === 'SCOR')
			? formatQrReference(document.qrReference)
			: null
	);
	const texts = $derived(
		[
			{ label: 'Einleitung', value: document.intro },
			{ label: 'Bemerkungen', value: document.notes },
			{ label: 'Bedingungen', value: document.terms }
		].filter((t): t is { label: string; value: string } => !!t.value?.trim())
	);

	interface MenuAction {
		label: string;
		run: () => void;
		destructive?: boolean;
	}
	const sendByMail = () =>
		openMail(`/documents/${document.id}/send`, `${documentLabel(document)} senden`);
	const mailAction: MenuAction = { label: 'Per E-Mail senden', run: sendByMail };
	/** Writes the missing counterpart of this document, with the same positions. */
	const copyAction = $derived.by((): MenuAction | null => {
		if (document.status === 'cancelled') return null;
		if (document.type === 'invoice' && !pipelineHasOffer)
			return { label: 'Offerte mit gleichen Positionen', run: () => derive('offer') };
		if (document.type === 'offer' && isDraft && !pipelineHasInvoice)
			return { label: 'Rechnung mit gleichen Positionen', run: () => derive('invoice') };
		return null;
	});
	const withCopy = (items: MenuAction[]) => (copyAction ? [copyAction, ...items] : items);

	async function run(label: string, action: () => Promise<unknown>, success?: string) {
		busy = label;
		try {
			await action();
			if (success) toast.success(success);
			await onchange();
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Aktion fehlgeschlagen');
		} finally {
			busy = null;
		}
	}

	const post = (path: string, body?: unknown) =>
		api.post<ApiDocument>(`/documents/${document.id}/${path}`, body);

	async function finalize() {
		const what = document.type === 'invoice' ? 'Rechnung' : 'Dokument';
		const ok = await confirmDialog({
			title: `${what} finalisieren?`,
			description: 'Es erhält eine Nummer und lässt sich danach nicht mehr ändern.',
			confirmLabel: 'Finalisieren'
		});
		if (!ok) return;
		busy = 'finalize';
		try {
			await post('finalize');
			toast.success('Finalisiert');
			await onchange();
		} catch (e) {
			showFinalizeError(e, 'Aktion fehlgeschlagen');
		} finally {
			busy = null;
		}
	}

	async function remove() {
		const ok = await confirmDialog({
			title: 'Entwurf in den Papierkorb verschieben?',
			description: 'Du kannst ihn aus dem Papierkorb wiederherstellen.',
			confirmLabel: 'Verschieben',
			destructive: true
		});
		if (!ok) return;
		await run('delete', () => api.delete(`/documents/${document.id}`), 'Entwurf gelöscht');
	}

	async function cancel() {
		const ok = await confirmDialog({
			title: `${documentLabel(document)} stornieren?`,
			confirmLabel: 'Stornieren',
			destructive: true
		});
		if (!ok) return;
		await run('cancel', () => post('cancel'), 'Storniert');
	}

	async function derive(type: 'offer' | 'invoice' | 'delivery_note') {
		busy = type;
		try {
			const created = await api.post<DocumentWithLines>(`/documents/${document.id}/derive`, {
				type
			});
			await goto(`/dokumente/${pipelineId}/${created.document.id}/bearbeiten`);
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Erstellen fehlgeschlagen');
			busy = null;
		}
	}

	async function creditNote() {
		const ok = await confirmDialog({
			title: 'Gutschrift zu dieser Rechnung erstellen?',
			description: 'Die Positionen werden als Entwurf übernommen.',
			confirmLabel: 'Gutschrift erstellen'
		});
		if (!ok) return;
		busy = 'credit';
		try {
			const created = await api.post<DocumentWithLines>(`/documents/${document.id}/credit-note`);
			await goto(`/dokumente/${pipelineId}/${created.document.id}/bearbeiten`);
		} catch (e) {
			toast.error(e instanceof ApiError ? e.userMessage : 'Erstellen fehlgeschlagen');
			busy = null;
		}
	}

	async function removePayment(payment: Payment) {
		const ok = await confirmDialog({
			title: `Zahlung über ${chf(payment.amount)} entfernen?`,
			confirmLabel: 'Entfernen',
			destructive: true
		});
		if (!ok) return;
		await run('payment', () => api.delete(`/payments/${payment.id}`), 'Zahlung entfernt');
	}

	const dateLine = $derived.by(() => {
		switch (document.type) {
			case 'offer':
				return `Gültig bis ${date(document.validUntil)}`;
			case 'invoice':
				return `Fällig am ${date(document.dueDate)}`;
			case 'delivery_note':
				return `Lieferdatum ${date(document.deliveryDate)}`;
			default:
				return '';
		}
	});
	const dateClass = $derived(
		status === 'overdue'
			? 'font-medium text-destructive-ink'
			: status === 'expired'
				? 'text-warning-ink'
				: ''
	);
	const relatedLine = $derived(
		related ? `${document.type === 'credit_note' ? 'Zu' : 'Aus'} ${documentLabel(related)}` : ''
	);
</script>

{#snippet more(items: MenuAction[])}
	<DropdownMenu.Root>
		<DropdownMenu.Trigger>
			{#snippet child({ props })}
				<Button size="icon-sm" variant="ghost" {...props} aria-label="Weitere Aktionen">
					<MoreHorizontal class="size-4" aria-hidden="true" />
				</Button>
			{/snippet}
		</DropdownMenu.Trigger>
		<DropdownMenu.Content align="end" class="w-auto min-w-44">
			{#each items as item (item.label)}
				{#if item.destructive && items.length > 1}<DropdownMenu.Separator />{/if}
				<DropdownMenu.Item
					variant={item.destructive ? 'destructive' : 'default'}
					disabled={busy !== null}
					onSelect={item.run}>{item.label}</DropdownMenu.Item
				>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Root>
{/snippet}

{#snippet pdfButton(label = 'PDF')}
	<Button size="sm" variant="outline" href={pdfHref} target="_blank" rel="noopener">
		{label}<span class="sr-only"> (öffnet in neuem Tab)</span>
	</Button>
{/snippet}

{#snippet mailButton()}
	<Button size="sm" variant="outline" disabled={busy !== null} onclick={sendByMail}
		>Per E-Mail senden</Button
	>
{/snippet}

<Card.Root>
	<Card.Header
		class="items-start has-data-[slot=card-action]:grid-cols-1 sm:has-data-[slot=card-action]:grid-cols-[1fr_auto]"
	>
		<div>
			<Card.Title class="flex flex-wrap items-center gap-2">
				{#if ontogglecollapsed}
					<Button
						size="icon-xs"
						variant="ghost"
						class="-ml-1"
						aria-expanded={!collapsed}
						aria-label="{documentLabel(document)} {collapsed ? 'aufklappen' : 'einklappen'}"
						onclick={ontogglecollapsed}
						>{#if collapsed}<ChevronRight aria-hidden="true" />{:else}<ChevronDown
								aria-hidden="true"
							/>{/if}</Button
					>
				{/if}
				{documentLabel(document)}
				<Badge variant={STATUS_VARIANT[status] ?? 'outline'}
					>{STATUS_LABELS[status] ?? status}</Badge
				>
			</Card.Title>
			<p class="mt-1 text-xs text-muted-foreground">
				Vom {date(document.issueDate)}
				{#if dateLine}· <span class={dateClass}>{dateLine}</span>{/if}
				{#if relatedLine}· {relatedLine}{/if}
			</p>
		</div>
		{#if document.type !== 'delivery_note'}
			<Card.Action
				class="col-start-1 row-span-1 row-start-auto justify-self-start sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:justify-self-end sm:text-right"
			>
				{#if isOpenInvoice}
					<p
						class="text-lg font-semibold whitespace-nowrap tabular-nums {status === 'overdue'
							? 'text-destructive'
							: ''}"
					>
						{chf(outstanding)} offen
					</p>
					<p class="text-xs text-muted-foreground tabular-nums">
						von {chf(document.total)}{paid > 0 ? ` · ${chf(paid)} bezahlt` : ''}
					</p>
				{:else}
					<p class="text-lg font-semibold whitespace-nowrap tabular-nums">{chf(document.total)}</p>
					{#if isIssuedInvoice}<p class="text-xs text-success-ink">Bezahlt</p>{/if}
				{/if}
			</Card.Action>
		{/if}
	</Card.Header>
	{#if !collapsed}
		<Card.Content class="space-y-4">
			<div class="flex flex-wrap items-center gap-2">
				{#if isDraft}
					<Button size="sm" href="/dokumente/{pipelineId}/{document.id}/bearbeiten"
						>Bearbeiten</Button
					>
					<Button size="sm" variant="outline" disabled={busy !== null} onclick={finalize}
						>{pending('finalize', 'Finalisieren')}</Button
					>
					{@render pdfButton('Vorschau')}
					{@render more(withCopy([{ label: 'Löschen', run: remove, destructive: true }]))}
				{:else if document.type === 'offer' && document.status === 'expired'}
					<Button
						size="sm"
						disabled={busy !== null}
						onclick={() => run('accept', () => post('accept'), 'Offerte angenommen')}
						>{pending('accept', 'Doch annehmen')}</Button
					>
					{@render pdfButton()}
					{@render mailButton()}
				{:else if document.type === 'offer' && document.status === 'sent'}
					<Button
						size="sm"
						disabled={busy !== null}
						onclick={() => run('accept', () => post('accept'), 'Offerte angenommen')}
						>{pending('accept', 'Annehmen')}</Button
					>
					<Button
						size="sm"
						variant="outline"
						disabled={busy !== null}
						onclick={() => run('reject', () => post('reject'), 'Offerte abgelehnt')}
						>{pending('reject', 'Ablehnen')}</Button
					>
					{@render pdfButton()}
					{@render more([
						mailAction,
						{ label: 'Rechnung erstellen', run: () => derive('invoice') },
						{ label: 'Lieferschein erstellen', run: () => derive('delivery_note') },
						{ label: 'Stornieren', run: cancel, destructive: true }
					])}
				{:else if document.type === 'offer' && document.status === 'accepted'}
					<Button
						size="sm"
						variant={hasInvoice ? 'outline' : 'default'}
						disabled={busy !== null}
						onclick={() => derive('invoice')}>{pending('invoice', 'Rechnung erstellen')}</Button
					>
					<Button
						size="sm"
						variant="outline"
						disabled={busy !== null}
						onclick={() => derive('delivery_note')}
						>{pending('delivery_note', 'Lieferschein erstellen')}</Button
					>
					{@render pdfButton()}
					{@render more([mailAction])}
				{:else if isOpenInvoice}
					<Button size="sm" disabled={busy !== null} onclick={() => (paymentOpen = true)}
						>Zahlung erfassen</Button
					>
					{#if canRemind}
						<Button
							size="sm"
							variant="outline"
							disabled={busy !== null}
							onclick={() => (reminderOpen = true)}
						>
							{REMINDER_LEVEL_LABELS[reminders.length + 1]}<span class="max-sm:hidden">
								erstellen</span
							>
						</Button>
					{:else}
						{@render mailButton()}
					{/if}
					{@render pdfButton()}
					{@render more(
						withCopy(
							canRemind
								? [mailAction, { label: 'Gutschrift erstellen', run: creditNote }]
								: [{ label: 'Gutschrift erstellen', run: creditNote }]
						)
					)}
				{:else}
					{@render pdfButton()}
					{@render mailButton()}
					{#if isIssuedInvoice}
						<Button size="sm" variant="outline" disabled={busy !== null} onclick={creditNote}
							>Gutschrift erstellen</Button
						>
					{/if}
					{#if copyAction}{@render more([copyAction])}{/if}
				{/if}
			</div>

			{#if lines.length > 0}
				<DocumentLines {document} {lines} />
			{/if}

			{#if texts.length > 0}
				<details class="group/texts">
					<summary
						class="flex w-fit cursor-pointer list-none items-center gap-1 rounded-md text-sm font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
					>
						<ChevronRight
							class="size-4 transition-transform group-open/texts:rotate-90 motion-reduce:transition-none"
							aria-hidden="true"
						/>
						Texte
					</summary>
					<div class="mt-2 space-y-3">
						{#each texts as text (text.label)}
							<div>
								<h3
									class="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase"
								>
									{text.label}
								</h3>
								<RichTextView value={text.value} />
							</div>
						{/each}
					</div>
				</details>
			{/if}

			{#if document.type === 'invoice' && payments.length > 0}
				<div>
					<h3 class="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
						Zahlungen
					</h3>
					<div class="mb-2">
						<p class="flex justify-between gap-4 text-xs text-muted-foreground tabular-nums">
							<span>{chf(paid)} von {chf(document.total)}</span>
							<span class="font-medium text-foreground">{percentPaid}%</span>
						</p>
						<div
							class="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"
							role="progressbar"
							aria-label="Bezahlter Anteil"
							aria-valuemin={0}
							aria-valuemax={100}
							aria-valuenow={percentPaid}
						>
							<div
								class="h-full rounded-full {percentPaid === 100 ? 'bg-success' : 'bg-primary'}"
								style="width: {percentPaid}%"
							></div>
						</div>
					</div>
					<ul class="divide-y divide-border text-sm">
						{#each payments as payment (payment.id)}
							<li
								class="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-0.5 py-1.5 sm:grid-cols-[6rem_7.5rem_minmax(0,1fr)_auto] sm:items-center"
							>
								<span class="tabular-nums">{date(payment.paidOn)}</span>
								<span class="text-right font-medium whitespace-nowrap tabular-nums"
									>{chf(payment.amount)}</span
								>
								<span
									class="col-span-full truncate text-xs text-muted-foreground sm:col-span-1 sm:text-sm"
									>{payment.method ? PAYMENT_METHOD_LABELS[payment.method] : ''}{payment.reference
										? ` · ${payment.reference}`
										: ''}{payment.note ? ` · ${payment.note}` : ''}</span
								>
								<span class="col-span-full flex justify-end gap-1 sm:col-span-1">
									<Button
										size="xs"
										variant="ghost"
										href="/api/v1/documents/{document.id}/payments/{payment.id}/receipt"
										target="_blank"
										rel="noopener"
										>Quittung<span class="sr-only"> (öffnet in neuem Tab)</span></Button
									>
									<Button
										size="xs"
										variant="ghost"
										aria-label="Quittung senden, Zahlung vom {date(payment.paidOn)}"
										onclick={() =>
											openMail(
												`/documents/${document.id}/payments/${payment.id}/receipt/send`,
												'Quittung senden'
											)}>Quittung senden</Button
									>
									<Button
										size="xs"
										variant="ghost"
										class="text-destructive hover:text-destructive"
										aria-label="Zahlung vom {date(payment.paidOn)} entfernen"
										onclick={() => removePayment(payment)}>Entfernen</Button
									>
								</span>
							</li>
						{/each}
					</ul>
					<p class="mt-1 flex justify-end gap-4 border-t border-border pt-2 text-xs tabular-nums">
						<span class="text-muted-foreground">Bezahlt {chf(paid)}</span>
						{#if outstanding > 0}
							<span class="font-medium">Offen {chf(outstanding)}</span>
						{:else}
							<span class="font-medium text-success-ink">Vollständig bezahlt</span>
						{/if}
					</p>
				</div>
			{/if}

			{#if document.type === 'invoice' && reminders.length > 0}
				<div>
					<h3 class="mb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
						Mahnungen
					</h3>
					<ul class="divide-y divide-border text-sm">
						{#each reminders as reminder (reminder.id)}
							<li class="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
								<span class="font-medium">{REMINDER_LEVEL_LABELS[reminder.level]}</span>
								<span class="tabular-nums"
									>{date(reminder.issuedOn)} · fällig {date(reminder.dueOn)}</span
								>
								{#if reminder.fee}<span class="text-muted-foreground tabular-nums"
										>Gebühr {chf(reminder.fee)}</span
									>{/if}
								<span class="text-xs {reminder.sentAt ? 'text-success-ink' : 'text-warning-ink'}">
									{reminder.sentAt ? `Versendet ${date(reminder.sentAt)}` : 'Noch nicht versendet'}
								</span>
								<span class="ml-auto flex gap-1">
									<Button
										size="xs"
										variant="ghost"
										href="/api/v1/documents/{document.id}/reminders/{reminder.id}/pdf"
										target="_blank"
										rel="noopener">PDF<span class="sr-only"> (öffnet in neuem Tab)</span></Button
									>
									<Button
										size="xs"
										variant="ghost"
										aria-label="{REMINDER_LEVEL_LABELS[reminder.level]} {reminder.sentAt
											? 'nochmals senden'
											: 'senden'}"
										onclick={() =>
											openMail(
												`/documents/${document.id}/reminders/${reminder.id}/send`,
												`${REMINDER_LEVEL_LABELS[reminder.level]} senden`
											)}>{reminder.sentAt ? 'Nochmals senden' : 'Senden'}</Button
									>
								</span>
							</li>
						{/each}
					</ul>
				</div>
			{/if}

			{#if qrReference}
				<p class="text-xs text-muted-foreground">
					Zahlungsreferenz
					<span class="font-mono wrap-anywhere text-foreground select-all">{qrReference}</span>
				</p>
			{/if}

			<p class="text-xs text-muted-foreground tabular-nums">
				{timeline.map((item) => `${item.label} ${dateTime(item.at)}`).join(' · ')}
			</p>
		</Card.Content>
	{/if}
</Card.Root>

<SendMailDialog
	bind:open={mailOpen}
	path={mail.path}
	title={mail.title}
	defaultTo={clientEmail ?? ''}
	onsent={onchange}
/>

{#if document.type === 'invoice'}
	<PaymentDialog
		bind:open={paymentOpen}
		documentId={document.id}
		{outstanding}
		onsaved={onchange}
	/>
	<ReminderDialog
		bind:open={reminderOpen}
		documentId={document.id}
		reference={documentLabel(document)}
		level={reminders.length + 1}
		onsaved={onchange}
	/>
{/if}
