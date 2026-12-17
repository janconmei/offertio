import { describe, expect, it } from 'vitest';
import { isoDate } from '../../shared/dates';
import { rappen } from '../../shared/money';
import { unwrap } from '../../shared/result';
import { fixedClock } from '../../ports/defaults';
import { seedOrganisation, testClientInput, testScope } from '../../testing/fixtures';
import { testContext } from '../../testing/in-memory';
import { createClient } from '../clients';
import { createPipeline } from '../pipelines';
import { upsertTextTemplate } from '../master-data';
import { createDocument } from './create-document';
import { finalizeDocument } from './finalize-document';
import { recordPayment } from './payments';
import { createReminder } from './reminders';
import {
	MAIL_DAILY_QUOTA,
	sendDocumentEmail,
	sendReceiptEmail,
	sendReminderEmail,
	documentEmailDraft,
	receiptEmailDraft,
	reminderEmailDraft
} from './send-email';

const scope = testScope();
const lines = [{ name: 'Arbeit', quantity: 1, unit: 'hour' as const, unitPrice: rappen(10000) }];

async function setup() {
	const ctx = testContext({ clock: fixedClock('2026-03-01T10:00:00Z') });
	seedOrganisation(ctx);
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const pipeline = unwrap(await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' }));
	const draft = unwrap(
		await createDocument(ctx, scope, {
			pipelineId: pipeline.id,
			type: 'invoice',
			lines,
			paymentTermsDays: 0
		})
	);
	return { ctx, client, pipeline, draft };
}

describe('sendDocumentEmail()', () => {
	it('refuses drafts and unconfigured mail', async () => {
		const { ctx, draft } = await setup();
		const result = await sendDocumentEmail(ctx, scope, {
			documentId: draft.document.id,
			to: 'kunde@example.ch'
		});
		expect(result.ok).toBe(false);
		const silent = testContext({ repos: ctx.repos, files: ctx.files, ids: ctx.ids, mail: null });
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		const noMail = await sendDocumentEmail(silent, scope, { documentId: invoice.id, to: 'k@e.ch' });
		expect(noMail.ok).toBe(false);
		if (!noMail.ok) expect(noMail.error.code).toBe('precondition_failed');
	});

	it('sends the frozen PDF with the filled template, logs it and stamps sent_at once', async () => {
		const { ctx, draft } = await setup();
		unwrap(
			await upsertTextTemplate(ctx, scope, {
				kind: 'email_document',
				language: 'de',
				body: 'Hallo {{client.name}}, Rechnung {{document.number}} über {{document.total}}, fällig {{document.due_date}}.'
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		const log = unwrap(
			await sendDocumentEmail(ctx, scope, { documentId: invoice.id, to: 'kunde@example.ch' })
		);
		const sent = ctx.mail!.sent;
		expect(sent).toHaveLength(1);
		expect(sent[0]?.subject).toBe(`Rechnung ${invoice.number} von Studio Muster`);
		expect(sent[0]?.text).toBe(
			`Hallo Beispiel AG, Rechnung ${invoice.number} über CHF 100.00, fällig 01.03.2026.`
		);
		expect(sent[0]?.replyTo).toBe('hallo@example.ch');
		expect(sent[0]?.attachments[0]?.filename).toBe(`${invoice.number}.pdf`);
		expect(sent[0]?.attachments[0]?.bytes.length).toBeGreaterThan(1000);
		expect(log.kind).toBe('document');
		expect(log.providerMessageId).toBe('mem-1');
		const stored = await ctx.repos.documents.findById(scope, invoice.id);
		expect(stored?.sentAt).toBe('2026-03-01T10:00:00.000Z');

		const later = testContext({
			clock: fixedClock('2026-03-05T10:00:00Z'),
			repos: ctx.repos,
			files: ctx.files,
			ids: ctx.ids,
			mail: ctx.mail
		});
		unwrap(
			await sendDocumentEmail(later, scope, {
				documentId: invoice.id,
				to: 'buchhaltung@example.ch',
				subject: 'Nochmals',
				body: 'Eigener Text'
			})
		);
		expect((await ctx.repos.documents.findById(scope, invoice.id))?.sentAt).toBe(
			'2026-03-01T10:00:00.000Z'
		);
		expect(ctx.mail!.sent[1]?.subject).toBe('Nochmals');
		expect(await ctx.repos.emailLog.listByDocument(scope, invoice.id)).toHaveLength(2);
	});

	it('sends reminders and receipts with their own PDFs', async () => {
		const { ctx, draft } = await setup();
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			files: ctx.files,
			ids: ctx.ids,
			mail: ctx.mail
		});
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		const reminderLog = unwrap(
			await sendReminderEmail(later, scope, {
				documentId: invoice.id,
				reminderId: reminder.id,
				to: 'kunde@example.ch'
			})
		);
		expect(reminderLog.reminderId).toBe(reminder.id);
		expect(ctx.mail!.sent[0]?.subject).toContain('Zahlungserinnerung');
		expect((await ctx.repos.reminders.findById(scope, reminder.id))?.sentAt).not.toBeNull();

		const payment = unwrap(
			await recordPayment(later, scope, {
				documentId: invoice.id,
				amount: rappen(4000),
				paidOn: isoDate('2026-03-21')
			})
		);
		const receiptLog = unwrap(
			await sendReceiptEmail(later, scope, {
				documentId: invoice.id,
				paymentId: payment.payment.id,
				to: 'kunde@example.ch'
			})
		);
		expect(receiptLog.kind).toBe('receipt');
		expect(ctx.mail!.sent[1]?.subject).toBe(
			`Quittung ${invoice.number}-Q1 zu Rechnung ${invoice.number}`
		);
	});

	it('keeps the PDF that sending froze when it stamps sent_at', async () => {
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
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files,
			mail: ctx.mail as never
		});
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		await ctx.repos.reminders.update(scope, { ...reminder, pdfFileId: null });

		unwrap(
			await sendReminderEmail(later, scope, {
				documentId: invoice.id,
				reminderId: reminder.id,
				to: 'kunde@example.ch'
			})
		);
		const stored = await ctx.repos.reminders.findById(scope, reminder.id);
		expect(stored?.sentAt).not.toBeNull();
		expect(stored?.pdfFileId).not.toBeNull();
	});

	it('keeps a document PDF frozen by the first send', async () => {
		const { ctx, pipeline } = await setup();
		const created = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'delivery_note', lines })
		);
		const note = unwrap(await finalizeDocument(ctx, scope, { documentId: created.document.id }));
		await ctx.repos.documents.update(scope, { ...note, pdfFileId: null, sentAt: null });

		unwrap(await sendDocumentEmail(ctx, scope, { documentId: note.id, to: 'kunde@example.ch' }));
		const stored = await ctx.repos.documents.findById(scope, note.id);
		expect(stored?.sentAt).not.toBeNull();
		expect(stored?.pdfFileId).not.toBeNull();
	});

	it('shows the text before sending, without a mailer and without writing', async () => {
		const { ctx, draft } = await setup();
		unwrap(
			await upsertTextTemplate(ctx, scope, {
				kind: 'email_document',
				language: 'de',
				body: '{{document.type}} {{document.number}} für {{client.name}}'
			})
		);
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		const offline = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			files: ctx.files,
			ids: ctx.ids,
			mail: null
		});
		const putsBefore = ctx.files.puts;
		expect(unwrap(await documentEmailDraft(offline, scope, { documentId: invoice.id }))).toEqual({
			subject: `Rechnung ${invoice.number} von Studio Muster`,
			body: `Rechnung ${invoice.number} für Beispiel AG`
		});
		const later = testContext({
			clock: fixedClock('2026-03-20T09:00:00Z'),
			repos: ctx.repos,
			files: ctx.files,
			ids: ctx.ids,
			mail: ctx.mail
		});
		const reminder = unwrap(await createReminder(later, scope, { documentId: invoice.id }));
		const reminderDraft = unwrap(
			await reminderEmailDraft(offline, scope, {
				documentId: invoice.id,
				reminderId: reminder.id
			})
		);
		expect(reminderDraft.subject).toContain(invoice.number!);
		const paid = unwrap(
			await recordPayment(later, scope, {
				documentId: invoice.id,
				amount: rappen(5000),
				paidOn: isoDate('2026-03-21')
			})
		);
		const receiptDraft = unwrap(
			await receiptEmailDraft(offline, scope, {
				documentId: invoice.id,
				paymentId: paid.payment.id
			})
		);
		expect(receiptDraft.subject).toBe(
			`Quittung ${invoice.number}-Q1 zu Rechnung ${invoice.number}`
		);
		expect(ctx.mail!.sent).toHaveLength(0);
		expect(ctx.files.puts).toBe(putsBefore + 1);
	});

	it('stops at the daily quota per organisation', async () => {
		const { ctx, draft } = await setup();
		const invoice = unwrap(await finalizeDocument(ctx, scope, { documentId: draft.document.id }));
		for (let i = 0; i < MAIL_DAILY_QUOTA; i += 1) {
			unwrap(await sendDocumentEmail(ctx, scope, { documentId: invoice.id, to: 'k@example.ch' }));
		}
		const over = await sendDocumentEmail(ctx, scope, {
			documentId: invoice.id,
			to: 'k@example.ch'
		});
		expect(over.ok).toBe(false);
		if (!over.ok) expect(over.error.details?.['hint']).toContain('Tageslimit');
		expect(ctx.mail!.sent).toHaveLength(MAIL_DAILY_QUOTA);
	});
});
