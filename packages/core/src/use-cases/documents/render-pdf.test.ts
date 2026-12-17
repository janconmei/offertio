import { describe, expect, it } from 'vitest';
import { rappen } from '../../shared/money';
import { unwrap } from '../../shared/result';
import { fixedClock } from '../../ports/defaults';
import { seedOrganisation, testClientInput, testScope } from '../../testing/fixtures';
import { testContext } from '../../testing/in-memory';
import { createClient } from '../clients';
import { createPipeline } from '../pipelines';
import { createDocument } from './create-document';
import { finalizeDocument } from './finalize-document';
import {
	documentPdfBytes,
	ensureDocumentPdf,
	relatedNumbers,
	renderMissingPdfs
} from './render-pdf';
import { createDocumentFromOffer } from './derive-documents';
import { createReminder } from './reminders';
import { recordPayment } from './payments';
import { receiptPdfBytes, reminderPdfBytes } from './render-extras';
import { isoDate } from '../../shared/dates';

const scope = testScope();
const lines = [{ name: 'Arbeit', quantity: 1, unit: 'hour' as const, unitPrice: rappen(10000) }];

async function setup() {
	const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
	seedOrganisation(ctx);
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const pipeline = unwrap(await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' }));
	return { ctx, client, pipeline };
}

describe('reminder and receipt PDFs', () => {
	it('freezes the reminder PDF at creation and renders receipts on demand', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines,
				paymentTermsDays: 0
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		const putsAfterFinalize = ctx.files.puts;
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		const first = unwrap(
			await reminderPdfBytes(later, scope, { documentId: invoice.id, reminderId: reminder.id })
		);
		expect(first.length).toBeGreaterThan(1000);
		expect(ctx.files.puts).toBe(putsAfterFinalize + 1);
		const again = unwrap(
			await reminderPdfBytes(later, scope, { documentId: invoice.id, reminderId: reminder.id })
		);
		expect(Buffer.from(again).equals(Buffer.from(first))).toBe(true);
		expect(ctx.files.puts).toBe(putsAfterFinalize + 1);
		expect((await ctx.repos.reminders.findById(scope, reminder.id))?.pdfFileId).not.toBeNull();

		const payment = unwrap(
			await recordPayment(later, scope, {
				documentId: invoice.id,
				amount: rappen(5000),
				paidOn: isoDate('2026-03-21')
			})
		);
		const receipt = unwrap(
			await receiptPdfBytes(later, scope, { documentId: invoice.id, paymentId: payment.payment.id })
		);
		expect(receipt.length).toBeGreaterThan(500);
		expect(ctx.files.puts).toBe(putsAfterFinalize + 1);

		const wrong = await receiptPdfBytes(later, scope, {
			documentId: invoice.id,
			paymentId: reminder.id
		});
		expect(wrong.ok).toBe(false);
	});
});

describe('PDF use-cases', () => {
	it('finalize stores the PDF once; ensureDocumentPdf returns the same file', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines })
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		expect(invoice.pdfFileId).not.toBeNull();
		expect(ctx.files.puts).toBe(1);
		const again = unwrap(await ensureDocumentPdf(ctx, scope, { documentId: invoice.id }));
		expect(again.id).toBe(invoice.pdfFileId);
		expect(ctx.files.puts).toBe(1);
		const stored = await ctx.repos.documents.findById(scope, invoice.id);
		expect(stored?.pdfFileId).toBe(invoice.pdfFileId);
	});

	it('serves the frozen bytes for finalized documents and a preview for drafts', async () => {
		const { ctx, pipeline } = await setup();
		const draft = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines })
		);
		const preview = unwrap(await documentPdfBytes(ctx, scope, { documentId: draft.document.id }));
		expect(preview.length).toBeGreaterThan(1000);
		expect(ctx.files.puts).toBe(0);

		const offer = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		const frozen = unwrap(await documentPdfBytes(ctx, scope, { documentId: offer.id }));
		const file = await ctx.files.get(scope, offer.pdfFileId!);
		expect(Buffer.from(frozen).equals(Buffer.from(file!.bytes))).toBe(true);
	});

	/** A finalized document as the migration leaves it: no frozen PDF yet. */
	async function migratedInvoice() {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type: 'invoice',
				lines,
				paymentTermsDays: 0
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		await ctx.repos.documents.update(scope, { ...invoice, pdfFileId: null });
		// Reminders need an overdue invoice, so the rest of these tests runs later.
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		return { ctx: later, invoice, putsBefore: ctx.files.puts };
	}

	it('reading the PDF of a migrated document stores nothing', async () => {
		const { ctx, invoice, putsBefore } = await migratedInvoice();
		const bytes = unwrap(await documentPdfBytes(ctx, scope, { documentId: invoice.id }));
		expect(bytes.length).toBeGreaterThan(1000);
		expect(ctx.files.puts).toBe(putsBefore);
		expect((await ctx.repos.documents.findById(scope, invoice.id))?.pdfFileId).toBeNull();
	});

	it('reading the PDF of a migrated reminder stores nothing', async () => {
		const { ctx, invoice } = await migratedInvoice();
		const reminder = unwrap(await createReminder(ctx, scope, { documentId: invoice.id }));
		await ctx.repos.reminders.update(scope, { ...reminder, pdfFileId: null });
		const putsBefore = ctx.files.puts;
		unwrap(await reminderPdfBytes(ctx, scope, { documentId: invoice.id, reminderId: reminder.id }));
		expect(ctx.files.puts).toBe(putsBefore);
		expect((await ctx.repos.reminders.findById(scope, reminder.id))?.pdfFileId).toBeNull();
	});

	it('renderMissingPdfs freezes what the migration left open, once', async () => {
		const { ctx, invoice } = await migratedInvoice();
		const reminder = unwrap(await createReminder(ctx, scope, { documentId: invoice.id }));
		await ctx.repos.reminders.update(scope, { ...reminder, pdfFileId: null });

		const dry = unwrap(await renderMissingPdfs(ctx, scope, { dryRun: true }));
		expect(dry).toEqual({ documents: 1, reminders: 1, failures: [] });
		expect((await ctx.repos.documents.findById(scope, invoice.id))?.pdfFileId).toBeNull();

		const done = unwrap(await renderMissingPdfs(ctx, scope, {}));
		expect(done).toEqual({ documents: 1, reminders: 1, failures: [] });
		expect((await ctx.repos.documents.findById(scope, invoice.id))?.pdfFileId).not.toBeNull();
		expect((await ctx.repos.reminders.findById(scope, reminder.id))?.pdfFileId).not.toBeNull();

		expect(unwrap(await renderMissingPdfs(ctx, scope, {}))).toEqual({
			documents: 0,
			reminders: 0,
			failures: []
		});
	});

	it('reports a missing frozen file instead of silently re-rendering', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines })
		);
		const offer = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		await ctx.files.delete(scope, offer.pdfFileId!);
		const result = await ensureDocumentPdf(ctx, scope, { documentId: offer.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('not_found');
	});

	it('names related documents: offer for delivery notes, corrected invoice for credit notes', async () => {
		const { ctx, pipeline } = await setup();
		const offer = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines })
		);
		const finalOffer = unwrap(
			await finalizeDocument(ctx, scope, { documentId: offer.document.id })
		);
		const invoice = unwrap(
			await createDocumentFromOffer(ctx, scope, { offerId: finalOffer.id, type: 'invoice' })
		);
		const finalInvoice = unwrap(
			await finalizeDocument(ctx, scope, { documentId: invoice.document.id })
		);
		const dn = unwrap(
			await createDocumentFromOffer(ctx, scope, { offerId: finalOffer.id, type: 'delivery_note' })
		);
		expect(await relatedNumbers(ctx, scope, dn.document)).toEqual({
			offerNumber: finalOffer.number,
			invoiceNumber: finalInvoice.number
		});
		// a second invoice from the same offer makes the invoice number ambiguous
		const second = unwrap(
			await createDocumentFromOffer(ctx, scope, { offerId: finalOffer.id, type: 'invoice' })
		);
		unwrap(await finalizeDocument(ctx, scope, { documentId: second.document.id }));
		expect((await relatedNumbers(ctx, scope, dn.document))?.invoiceNumber).toBeNull();
	});
});
