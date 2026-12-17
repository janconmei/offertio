import type { IsoDate } from '../../shared/dates';
import type { Uuid } from '../../shared/ids';
import { rappen, sumRappen } from '../../shared/money';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { Invoice } from '../../documents/document';
import type { Reminder } from '../../documents/reminder';
import { paidTotal } from '../../documents/payment';
import type { Scope, UseCaseContext } from '../../ports';
import { renderReceiptPdf, renderReminderPdf } from '../../pdf';
import { loadDocument, touch } from '../shared';

async function loadLogo(ctx: UseCaseContext, scope: Scope, fileId: string | null) {
	if (!fileId) return null;
	try {
		return (await ctx.files.get(scope, fileId as Uuid))?.bytes ?? null;
	} catch {
		return null;
	}
}

type FinalizedInvoice = Invoice & {
	senderSnapshot: NonNullable<Invoice['senderSnapshot']>;
	clientSnapshot: NonNullable<Invoice['clientSnapshot']>;
};

async function loadFinalizedInvoice(
	ctx: UseCaseContext,
	scope: Scope,
	documentId: Uuid
): Promise<Result<FinalizedInvoice>> {
	const loaded = await loadDocument(ctx, scope, documentId);
	if (!loaded.ok) return loaded;
	const invoice = loaded.value;
	if (invoice.type !== 'invoice')
		return err(domainError('validation', 'Not an invoice', { type: invoice.type }));
	if (invoice.finalizedAt === null || !invoice.senderSnapshot || !invoice.clientSnapshot)
		return err(domainError('precondition_failed', 'Invoice is not finalized'));
	return ok(invoice as never);
}

async function loadReminder(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid; reminderId: Uuid }
) {
	const invoice = await loadFinalizedInvoice(ctx, scope, input.documentId);
	if (!invoice.ok) return invoice;
	const reminder = await ctx.repos.reminders.findById(scope, input.reminderId);
	if (!reminder || reminder.documentId !== invoice.value.id)
		return err(domainError('not_found', 'Reminder not found'));
	return ok({ invoice: invoice.value, reminder });
}

async function renderReminder(
	ctx: UseCaseContext,
	scope: Scope,
	{ invoice, reminder }: { invoice: FinalizedInvoice; reminder: Reminder }
): Promise<Result<Uint8Array>> {
	const payments = await ctx.repos.payments.listByDocument(scope, invoice.id);
	return renderReminderPdf({
		invoice,
		reminder,
		// As of the reminder's date, so the file reads the same whenever it is rendered.
		paid: paidTotal(payments.filter((p) => p.paidOn <= reminder.issuedOn)),
		sender: invoice.senderSnapshot,
		client: invoice.clientSnapshot,
		logo: await loadLogo(ctx, scope, invoice.senderSnapshot.logoFileId)
	});
}

async function storedReminderBytes(
	ctx: UseCaseContext,
	scope: Scope,
	fileId: Uuid
): Promise<Result<Uint8Array>> {
	const stored = await ctx.files.get(scope, fileId);
	if (stored) return ok(stored.bytes);
	return err(domainError('not_found', 'The reminder PDF is missing from storage', { fileId }));
}

/**
 * Reading never writes: the frozen file, or for a reminder without one (migrated,
 * until the migration's PDF step) a rendering with the amount open right now.
 */
export async function reminderPdfBytes(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid; reminderId: Uuid }
): Promise<Result<Uint8Array>> {
	const loaded = await loadReminder(ctx, scope, input);
	if (!loaded.ok) return loaded;
	if (loaded.value.reminder.pdfFileId)
		return storedReminderBytes(ctx, scope, loaded.value.reminder.pdfFileId);
	return renderReminder(ctx, scope, loaded.value);
}

/**
 * Renders the reminder once, with the amount still open at that moment, and freezes
 * it like a document PDF: the customer received exactly this file. Runs when the
 * reminder is created or sent, and in the migration's PDF step.
 */
export async function ensureReminderPdf(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid; reminderId: Uuid }
): Promise<Result<Uint8Array>> {
	const loaded = await loadReminder(ctx, scope, input);
	if (!loaded.ok) return loaded;
	const { invoice, reminder } = loaded.value;
	if (reminder.pdfFileId) return storedReminderBytes(ctx, scope, reminder.pdfFileId);

	const rendered = await renderReminder(ctx, scope, loaded.value);
	if (!rendered.ok) return rendered;
	const file = await ctx.files.put(scope, {
		kind: 'document_pdf',
		bytes: rendered.value,
		mime: 'application/pdf',
		name: `${invoice.number}-mahnung-${reminder.level}.pdf`
	});
	await ctx.repos.reminders.update(scope, touch(ctx, { ...reminder, pdfFileId: file.id }));
	return ok(rendered.value);
}

/** Receipt number as the old app printed it: invoice number plus the payment's rank. */
export function receiptNumberFor(invoiceNumber: string, rank: number): string {
	return `${invoiceNumber}-Q${rank}`;
}

/**
 * Payment receipts are generated on demand and never stored: they only confirm
 * what the payments table already says.
 */
export async function receiptPdfBytes(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid; paymentId: Uuid }
): Promise<Result<Uint8Array>> {
	const invoice = await loadFinalizedInvoice(ctx, scope, input.documentId);
	if (!invoice.ok) return invoice;
	const payments = (await ctx.repos.payments.listByDocument(scope, invoice.value.id))
		.filter((p) => p.deletedAt === null)
		.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.createdAt.localeCompare(b.createdAt));
	const rank = payments.findIndex((p) => p.id === input.paymentId);
	const payment = payments[rank];
	if (!payment) return err(domainError('not_found', 'Payment not found'));
	const reminders = await ctx.repos.reminders.listByDocument(scope, invoice.value.id);
	const paidUpToHere = sumRappen(payments.slice(0, rank + 1).map((p) => p.amount));
	return renderReceiptPdf({
		invoice: invoice.value,
		payment,
		paidTotal: paidUpToHere,
		reminderFees: sumRappen(reminders.map((r) => r.fee ?? rappen(0))),
		receiptNumber: receiptNumberFor(invoice.value.number ?? invoice.value.id, rank + 1),
		issuedOn: ctx.clock.today() as IsoDate,
		sender: invoice.value.senderSnapshot,
		client: invoice.value.clientSnapshot,
		logo: await loadLogo(ctx, scope, invoice.value.senderSnapshot.logoFileId)
	});
}
