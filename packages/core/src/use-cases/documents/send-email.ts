import { z } from 'zod';
import type { Uuid } from '../../shared/ids';
import { toIsoDateTime } from '../../shared/dates';
import { UuidSchema } from '../../shared/schemas';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { Document } from '../../documents/document';
import { REMINDER_TITLES_DE } from '../../pdf/templates/reminder';
import { DEFAULT_TEMPLATES_DE, renderTemplate } from '../../crosscutting/text-template';
import type { EmailLog } from '../../crosscutting/files';
import type { Scope, UseCaseContext } from '../../ports';
import type { MailAttachment } from '../../ports/mail';
import {
	DOCUMENT_TYPE_LABELS_DE,
	loadDocument,
	loadPipeline,
	logSystemActivity,
	touch
} from '../shared';
import { documentPdfBytes, ensureDocumentPdf } from './render-pdf';
import { documentTemplateValues } from './template-values';
import type { Reminder } from '../../documents/reminder';
import { ensureReminderPdf, receiptNumberFor, receiptPdfBytes } from './render-extras';

const MailFieldsSchema = z.object({
	to: z.email(),
	/** Defaults to the German subject line built from type, number and sender. */
	subject: z.string().trim().min(1).max(500).optional(),
	/** Defaults to the organisation's e-mail template with placeholders filled in. */
	body: z.string().max(10_000).optional()
});

/** Per organisation and rolling 24 hours (decision 19). */
export const MAIL_DAILY_QUOTA = 100;

export const SendDocumentEmailInputSchema = MailFieldsSchema.extend({ documentId: UuidSchema });
export type SendDocumentEmailInput = z.infer<typeof SendDocumentEmailInputSchema>;
export const SendReminderEmailInputSchema = MailFieldsSchema.extend({
	documentId: UuidSchema,
	reminderId: UuidSchema
});
export type SendReminderEmailInput = z.infer<typeof SendReminderEmailInputSchema>;
export const SendReceiptEmailInputSchema = MailFieldsSchema.extend({
	documentId: UuidSchema,
	paymentId: UuidSchema
});
export type SendReceiptEmailInput = z.infer<typeof SendReceiptEmailInputSchema>;

export interface EmailDraft {
	subject: string;
	body: string;
}

async function loadForMail(ctx: UseCaseContext, scope: Scope, documentId: Uuid) {
	const loaded = await loadDocument(ctx, scope, documentId);
	if (!loaded.ok) return loaded;
	const document = loaded.value;
	if (document.finalizedAt === null) {
		return err(domainError('precondition_failed', 'Only finalized documents are sent'));
	}
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	const pipeline = await loadPipeline(ctx, scope, document.pipelineId);
	if (!pipeline.ok) return pipeline;
	return ok({
		document,
		organisation,
		pipeline: pipeline.value,
		values: documentTemplateValues(document)
	});
}

async function prepare(ctx: UseCaseContext, scope: Scope, documentId: Uuid) {
	if (!ctx.mail) {
		return err(domainError('precondition_failed', 'E-Mail-Versand ist nicht konfiguriert'));
	}
	return loadForMail(ctx, scope, documentId);
}

function documentSubject(document: Document, organisationName: string): string {
	return (
		`${DOCUMENT_TYPE_LABELS_DE[document.type]} ${document.number ?? ''}`.trim() +
		` von ${organisationName}`
	);
}

function reminderSubject(document: Document, reminder: Reminder, organisationName: string): string {
	return `${REMINDER_TITLES_DE[reminder.level]} zu Rechnung ${document.number ?? ''} von ${organisationName}`;
}

/** The receipt's number from the payment's rank; null when the payment is not on this invoice. */
async function receiptNumberOf(
	ctx: UseCaseContext,
	scope: Scope,
	document: Document,
	paymentId: Uuid
): Promise<string | null> {
	const payments = (await ctx.repos.payments.listByDocument(scope, document.id))
		.filter((p) => p.deletedAt === null)
		.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.createdAt.localeCompare(b.createdAt));
	const rank = payments.findIndex((p) => p.id === paymentId) + 1;
	return rank === 0 ? null : receiptNumberFor(document.number ?? document.id, rank);
}

async function bodyFor(
	ctx: UseCaseContext,
	scope: Scope,
	kind: 'email_document' | 'email_reminder' | 'email_receipt',
	language: Document['language'],
	values: Parameters<typeof renderTemplate>[1],
	override: string | undefined
): Promise<string> {
	if (override !== undefined) return renderTemplate(override, values);
	const template = await ctx.repos.textTemplates.find(scope, kind, language);
	return renderTemplate(template?.body || DEFAULT_TEMPLATES_DE[kind], values);
}

async function deliver(
	ctx: UseCaseContext,
	scope: Scope,
	input: {
		kind: EmailLog['kind'];
		to: string;
		replyTo: string | null;
		subject: string;
		text: string;
		attachments: MailAttachment[];
		documentId: Uuid;
		reminderId: Uuid | null;
		clientId: Uuid;
		activity: string;
	}
): Promise<Result<EmailLog>> {
	if (!ctx.mail)
		return err(domainError('precondition_failed', 'E-Mail-Versand ist nicht konfiguriert'));
	// Daily quota per organisation: an authenticated account must not become a mail relay.
	const since = toIsoDateTime(new Date(ctx.clock.now().getTime() - 24 * 60 * 60 * 1000));
	if ((await ctx.repos.emailLog.countSince(scope, since)) >= MAIL_DAILY_QUOTA) {
		return err(
			domainError('precondition_failed', 'Daily mail quota reached', {
				hint: `Tageslimit von ${MAIL_DAILY_QUOTA} E-Mails erreicht. Morgen geht es weiter.`
			})
		);
	}
	let messageId: string | null;
	try {
		({ messageId } = await ctx.mail.send({
			to: input.to,
			replyTo: input.replyTo,
			subject: input.subject,
			text: input.text,
			attachments: input.attachments
		}));
	} catch (error) {
		// Only the error class reaches the log: provider bodies can echo addresses.
		console.error('[mail] send failed', error instanceof Error ? error.name : 'unknown');
		return err(
			domainError('precondition_failed', 'Mail provider rejected the message', {
				hint: 'Die E-Mail konnte nicht versendet werden. Bitte später nochmals versuchen.'
			})
		);
	}
	const now = toIsoDateTime(ctx.clock.now());
	const entry: EmailLog = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		kind: input.kind,
		to: input.to,
		subject: input.subject,
		sentAt: now,
		sentBy: scope.memberId,
		documentId: input.documentId,
		reminderId: input.reminderId,
		providerMessageId: messageId,
		status: 'sent'
	};
	await ctx.repos.emailLog.insert(scope, entry);
	await logSystemActivity(ctx, scope, {
		clientId: input.clientId,
		content: input.activity,
		documentId: input.documentId
	});
	return ok(entry);
}

/** Sends the frozen PDF of a finalized document; the first send stamps sent_at. */
export async function sendDocumentEmail(
	ctx: UseCaseContext,
	scope: Scope,
	input: SendDocumentEmailInput
): Promise<Result<EmailLog>> {
	const prepared = await prepare(ctx, scope, input.documentId);
	if (!prepared.ok) return prepared;
	const { document, organisation, pipeline, values } = prepared.value;
	// Sending is the moment the customer gets this file, so it freezes here at the latest.
	const frozen = await ensureDocumentPdf(ctx, scope, { documentId: document.id });
	if (!frozen.ok) return frozen;
	const pdf = await documentPdfBytes(ctx, scope, { documentId: document.id });
	if (!pdf.ok) return pdf;
	const label = `${DOCUMENT_TYPE_LABELS_DE[document.type]} ${document.number ?? ''}`.trim();
	const sent = await deliver(ctx, scope, {
		kind: 'document',
		to: input.to,
		replyTo: organisation.email || null,
		subject: input.subject ?? documentSubject(document, organisation.name),
		text: await bodyFor(ctx, scope, 'email_document', document.language, values, input.body),
		attachments: [
			{ filename: `${document.number}.pdf`, mime: 'application/pdf', bytes: pdf.value }
		],
		documentId: document.id,
		reminderId: null,
		clientId: pipeline.clientId,
		activity: `${label} per E-Mail an ${input.to} gesendet`
	});
	if (!sent.ok) return sent;
	if (document.sentAt === null) {
		// Re-read: sending may just have frozen the PDF on this row.
		const current = (await ctx.repos.documents.findById(scope, document.id)) ?? document;
		await ctx.repos.documents.update(
			scope,
			touch(ctx, { ...current, sentAt: toIsoDateTime(ctx.clock.now()) } as Document)
		);
	}
	return sent;
}

export async function sendReminderEmail(
	ctx: UseCaseContext,
	scope: Scope,
	input: SendReminderEmailInput
): Promise<Result<EmailLog>> {
	const prepared = await prepare(ctx, scope, input.documentId);
	if (!prepared.ok) return prepared;
	const { document, organisation, pipeline, values } = prepared.value;
	const reminder = await ctx.repos.reminders.findById(scope, input.reminderId);
	if (!reminder || reminder.documentId !== document.id)
		return err(domainError('not_found', 'Reminder not found'));
	const pdf = await ensureReminderPdf(ctx, scope, {
		documentId: document.id,
		reminderId: reminder.id
	});
	if (!pdf.ok) return pdf;
	const label = REMINDER_TITLES_DE[reminder.level];
	const sent = await deliver(ctx, scope, {
		kind: 'reminder',
		to: input.to,
		replyTo: organisation.email || null,
		subject: input.subject ?? reminderSubject(document, reminder, organisation.name),
		text: await bodyFor(ctx, scope, 'email_reminder', document.language, values, input.body),
		attachments: [
			{
				filename: `${document.number}-mahnung-${reminder.level}.pdf`,
				mime: 'application/pdf',
				bytes: pdf.value
			}
		],
		documentId: document.id,
		reminderId: reminder.id,
		clientId: pipeline.clientId,
		activity: `${label} zu Rechnung ${document.number ?? ''} per E-Mail an ${input.to} gesendet`
	});
	if (!sent.ok) return sent;
	if (reminder.sentAt === null) {
		// Re-read: sending may just have frozen the PDF on this row.
		const current = (await ctx.repos.reminders.findById(scope, reminder.id)) ?? reminder;
		await ctx.repos.reminders.update(
			scope,
			touch(ctx, { ...current, sentAt: toIsoDateTime(ctx.clock.now()) })
		);
	}
	return sent;
}

export async function sendReceiptEmail(
	ctx: UseCaseContext,
	scope: Scope,
	input: SendReceiptEmailInput
): Promise<Result<EmailLog>> {
	const prepared = await prepare(ctx, scope, input.documentId);
	if (!prepared.ok) return prepared;
	const { document, organisation, pipeline, values } = prepared.value;
	const pdf = await receiptPdfBytes(ctx, scope, {
		documentId: document.id,
		paymentId: input.paymentId
	});
	if (!pdf.ok) return pdf;
	const receiptNumber =
		(await receiptNumberOf(ctx, scope, document, input.paymentId)) ??
		receiptNumberFor(document.number ?? document.id, 0);
	return deliver(ctx, scope, {
		kind: 'receipt',
		to: input.to,
		replyTo: organisation.email || null,
		subject: input.subject ?? `Quittung ${receiptNumber} zu Rechnung ${document.number ?? ''}`,
		text: await bodyFor(ctx, scope, 'email_receipt', document.language, values, input.body),
		attachments: [{ filename: `${receiptNumber}.pdf`, mime: 'application/pdf', bytes: pdf.value }],
		documentId: document.id,
		reminderId: null,
		clientId: pipeline.clientId,
		activity: `Quittung ${receiptNumber} per E-Mail an ${input.to} gesendet`
	});
}

/** What sending would put in the mail, so the user sees it first. Reading only. */
export async function documentEmailDraft(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid }
): Promise<Result<EmailDraft>> {
	const loaded = await loadForMail(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const { document, organisation, values } = loaded.value;
	return ok({
		subject: documentSubject(document, organisation.name),
		body: await bodyFor(ctx, scope, 'email_document', document.language, values, undefined)
	});
}

export async function reminderEmailDraft(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid; reminderId: Uuid }
): Promise<Result<EmailDraft>> {
	const loaded = await loadForMail(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const { document, organisation, values } = loaded.value;
	const reminder = await ctx.repos.reminders.findById(scope, input.reminderId);
	if (!reminder || reminder.documentId !== document.id)
		return err(domainError('not_found', 'Reminder not found'));
	return ok({
		subject: reminderSubject(document, reminder, organisation.name),
		body: await bodyFor(ctx, scope, 'email_reminder', document.language, values, undefined)
	});
}

export async function receiptEmailDraft(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid; paymentId: Uuid }
): Promise<Result<EmailDraft>> {
	const loaded = await loadForMail(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const { document, values } = loaded.value;
	const receiptNumber = await receiptNumberOf(ctx, scope, document, input.paymentId);
	if (receiptNumber === null) return err(domainError('not_found', 'Payment not found'));
	return ok({
		subject: `Quittung ${receiptNumber} zu Rechnung ${document.number ?? ''}`,
		body: await bodyFor(ctx, scope, 'email_receipt', document.language, values, undefined)
	});
}
