import { createRoute, z } from '@hono/zod-openapi';
import {
	EmailLogSchema,
	SendDocumentEmailInputSchema,
	SendReceiptEmailInputSchema,
	SendReminderEmailInputSchema,
	UuidSchema,
	documentEmailDraft,
	loadDocument,
	receiptEmailDraft,
	reminderEmailDraft,
	sendDocumentEmail,
	sendReceiptEmail,
	sendReminderEmail
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { createdResponses, okResponses } from '../lib/errors';
import { named } from '../lib/schema';
import { fail, respond } from '../lib/respond';

const EmailLogResponse = named(EmailLogSchema, 'EmailLog');
const MailFields = SendDocumentEmailInputSchema.omit({ documentId: true });
const json = <T extends z.ZodType>(schema: T) => ({
	body: { content: { 'application/json': { schema } } }
});

const sendDocument = createRoute({
	method: 'post',
	path: '/documents/{id}/send',
	tags: ['mail'],
	summary: 'E-mail the frozen PDF of a finalized document',
	request: {
		params: z.object({ id: UuidSchema }),
		...json(named(MailFields, 'SendMailInput'))
	},
	responses: createdResponses(EmailLogResponse, 'Sent')
});

const sendReminder = createRoute({
	method: 'post',
	path: '/documents/{id}/reminders/{reminderId}/send',
	tags: ['mail'],
	summary: 'E-mail a reminder',
	request: {
		params: z.object({ id: UuidSchema, reminderId: UuidSchema }),
		...json(
			named(
				SendReminderEmailInputSchema.omit({ documentId: true, reminderId: true }),
				'SendMailInput'
			)
		)
	},
	responses: createdResponses(EmailLogResponse, 'Sent')
});

const sendReceipt = createRoute({
	method: 'post',
	path: '/documents/{id}/payments/{paymentId}/receipt/send',
	tags: ['mail'],
	summary: 'E-mail a payment receipt',
	request: {
		params: z.object({ id: UuidSchema, paymentId: UuidSchema }),
		...json(
			named(
				SendReceiptEmailInputSchema.omit({ documentId: true, paymentId: true }),
				'SendMailInput'
			)
		)
	},
	responses: createdResponses(EmailLogResponse, 'Sent')
});

const listEmails = createRoute({
	method: 'get',
	path: '/documents/{id}/emails',
	tags: ['mail'],
	summary: 'Sent e-mails of a document, newest first',
	request: { params: z.object({ id: UuidSchema }) },
	responses: okResponses(z.array(EmailLogResponse), 'E-mail log')
});

const EmailDraftResponse = named(z.object({ subject: z.string(), body: z.string() }), 'EmailDraft');

const documentDraft = createRoute({
	method: 'get',
	path: '/documents/{id}/send-draft',
	tags: ['mail'],
	summary: 'Subject and text a sent document would carry',
	request: { params: z.object({ id: UuidSchema }) },
	responses: okResponses(EmailDraftResponse, 'Draft')
});

const reminderDraft = createRoute({
	method: 'get',
	path: '/documents/{id}/reminders/{reminderId}/send-draft',
	tags: ['mail'],
	summary: 'Subject and text a sent reminder would carry',
	request: { params: z.object({ id: UuidSchema, reminderId: UuidSchema }) },
	responses: okResponses(EmailDraftResponse, 'Draft')
});

const receiptDraft = createRoute({
	method: 'get',
	path: '/documents/{id}/payments/{paymentId}/receipt/send-draft',
	tags: ['mail'],
	summary: 'Subject and text a sent receipt would carry',
	request: { params: z.object({ id: UuidSchema, paymentId: UuidSchema }) },
	responses: okResponses(EmailDraftResponse, 'Draft')
});

export const mailRouter = createRouter()
	.openapi(documentDraft, async (c) =>
		respond(
			c,
			await documentEmailDraft(c.var.ctx, c.var.scope, { documentId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(reminderDraft, async (c) => {
		const { id, reminderId } = c.req.valid('param');
		return respond(
			c,
			await reminderEmailDraft(c.var.ctx, c.var.scope, { documentId: id, reminderId }),
			200
		);
	})
	.openapi(receiptDraft, async (c) => {
		const { id, paymentId } = c.req.valid('param');
		return respond(
			c,
			await receiptEmailDraft(c.var.ctx, c.var.scope, { documentId: id, paymentId }),
			200
		);
	})
	.openapi(sendDocument, async (c) =>
		respond(
			c,
			await sendDocumentEmail(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(sendReminder, async (c) =>
		respond(
			c,
			await sendReminderEmail(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id,
				reminderId: c.req.valid('param').reminderId
			}),
			201
		)
	)
	.openapi(sendReceipt, async (c) =>
		respond(
			c,
			await sendReceiptEmail(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id,
				paymentId: c.req.valid('param').paymentId
			}),
			201
		)
	)
	.openapi(listEmails, async (c) => {
		const loaded = await loadDocument(c.var.ctx, c.var.scope, c.req.valid('param').id);
		if (!loaded.ok) return fail(c, loaded.error);
		return c.json(
			[...(await c.var.ctx.repos.emailLog.listByDocument(c.var.scope, loaded.value.id))].sort(
				(a, b) => b.sentAt.localeCompare(a.sentAt)
			),
			200
		);
	});
