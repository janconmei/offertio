import { createRoute, z } from '@hono/zod-openapi';
import {
	CreateDocumentInputSchema,
	CreateReminderInputSchema,
	DocumentLineSchema,
	DocumentSchema,
	PaymentSchema,
	RecordPaymentInputSchema,
	ReminderSchema,
	UpdateDraftDocumentInputSchema,
	UuidSchema,
	acceptOffer,
	cancelDocument,
	createCreditNote,
	createDocument,
	DERIVABLE_TYPES,
	deriveDocument,
	createReminder,
	deletePayment,
	finalizeDocument,
	loadDocument,
	recordPayment,
	rejectOffer,
	updateDraftDocument,
	AddTimeEntriesInputSchema,
	DocumentTypeSchema,
	addTimeEntriesToDraft,
	deleteDraftDocument,
	documentPdfBytes,
	reminderPdfBytes,
	receiptPdfBytes,
	ok,
	err
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { createdResponses, errorResponses, okResponses, DeletedSchema } from '../lib/errors';
import { fail, respond } from '../lib/respond';

const DocumentResponse = named(DocumentSchema, 'Document');
const DocumentWithLines = z
	.object({
		document: DocumentResponse,
		lines: z.array(named(DocumentLineSchema, 'DocumentLine'))
	})
	.openapi('DocumentWithLines');
const PaymentResponse = named(PaymentSchema, 'Payment');
const ReminderResponse = named(ReminderSchema, 'Reminder');

const idParam = z.object({ id: UuidSchema });

const body = <T extends z.ZodType>(schema: T) => ({
	body: { content: { 'application/json': { schema } } }
});

const listDocuments = createRoute({
	method: 'get',
	path: '/documents',
	tags: ['documents'],
	summary: 'List live documents, newest first',
	request: { query: z.object({ type: DocumentTypeSchema.optional() }) },
	responses: okResponses(z.array(DocumentResponse), 'Documents')
});

const deleteDocumentRoute = createRoute({
	method: 'delete',
	path: '/documents/{id}',
	tags: ['documents'],
	summary: 'Trash a draft and release its billed time',
	request: { params: idParam },
	responses: okResponses(DeletedSchema, 'Trashed')
});

const pdfRoute = createRoute({
	method: 'get',
	path: '/documents/{id}/pdf',
	tags: ['documents'],
	summary: 'The frozen PDF of a finalized document, or a preview of a draft',
	request: { params: idParam },
	responses: {
		200: {
			description: 'PDF bytes',
			content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } }
		},
		401: errorResponses[401],
		404: errorResponses[404],
		422: errorResponses[422]
	}
});

const pdfResponses = {
	200: {
		description: 'PDF bytes',
		content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } }
	},
	401: errorResponses[401],
	404: errorResponses[404],
	422: errorResponses[422]
};

const reminderPdfRoute = createRoute({
	method: 'get',
	path: '/documents/{id}/reminders/{reminderId}/pdf',
	tags: ['documents'],
	summary: 'The reminder PDF: the frozen file, or a rendering when none is stored yet',
	request: { params: z.object({ id: UuidSchema, reminderId: UuidSchema }) },
	responses: pdfResponses
});

const receiptPdfRoute = createRoute({
	method: 'get',
	path: '/documents/{id}/payments/{paymentId}/receipt',
	tags: ['documents'],
	summary: 'A payment receipt, rendered on demand',
	request: { params: z.object({ id: UuidSchema, paymentId: UuidSchema }) },
	responses: pdfResponses
});

const billTimeRoute = createRoute({
	method: 'post',
	path: '/documents/{id}/time-entries',
	tags: ['documents'],
	summary: 'Append billed time entries as lines to a draft',
	request: {
		params: idParam,
		...body(named(AddTimeEntriesInputSchema.omit({ documentId: true }), 'AddTimeEntriesInput'))
	},
	responses: okResponses(DocumentWithLines, 'Updated draft')
});

const postDocument = createRoute({
	method: 'post',
	path: '/documents',
	tags: ['documents'],
	summary: 'Create a draft document in a pipeline',
	// sourceDocumentId is set by /derive only; correctsDocumentId is checked by the use-case.
	request: body(
		named(CreateDocumentInputSchema.omit({ sourceDocumentId: true }), 'CreateDocumentInput')
	),
	responses: createdResponses(DocumentWithLines, 'Created draft')
});

const getDocument = createRoute({
	method: 'get',
	path: '/documents/{id}',
	tags: ['documents'],
	summary: 'Get a document with its lines',
	request: { params: idParam },
	responses: okResponses(DocumentWithLines, 'Document and lines')
});

const patchDocument = createRoute({
	method: 'patch',
	path: '/documents/{id}',
	tags: ['documents'],
	summary: 'Edit a draft',
	request: {
		params: idParam,
		...body(
			named(UpdateDraftDocumentInputSchema.omit({ documentId: true }), 'UpdateDraftDocumentInput')
		)
	},
	responses: okResponses(DocumentWithLines, 'Updated draft')
});

const action = (name: string, summary: string) =>
	createRoute({
		method: 'post',
		path: `/documents/{id}/${name}`,
		tags: ['documents'],
		summary,
		request: { params: idParam },
		responses: okResponses(DocumentResponse, 'Updated document')
	});

const finalizeRoute = action(
	'finalize',
	'Finalize: allocate the number, freeze the document, mark it sent'
);
const acceptRoute = action('accept', 'Accept a sent offer');
const rejectRoute = action('reject', 'Reject a sent offer');
const cancelRoute = action('cancel', 'Cancel a draft or sent offer, or a draft invoice');

const deriveRoute = createRoute({
	method: 'post',
	path: '/documents/{id}/derive',
	tags: ['documents'],
	summary: 'Create a draft with the lines of another document of the Vorgang',
	request: {
		params: idParam,
		...body(z.object({ type: z.enum(DERIVABLE_TYPES) }).openapi('DeriveDocumentInput'))
	},
	responses: createdResponses(DocumentWithLines, 'Created draft')
});

const creditNoteRoute = createRoute({
	method: 'post',
	path: '/documents/{id}/credit-note',
	tags: ['documents'],
	summary: 'Create a credit note correcting a finalized invoice',
	request: { params: idParam },
	responses: createdResponses(DocumentWithLines, 'Created draft')
});

const postPayment = createRoute({
	method: 'post',
	path: '/documents/{id}/payments',
	tags: ['payments'],
	summary: 'Record a payment on a sent invoice',
	request: {
		params: idParam,
		...body(named(RecordPaymentInputSchema.omit({ documentId: true }), 'RecordPaymentInput'))
	},
	responses: createdResponses(
		z.object({ payment: PaymentResponse, invoice: DocumentResponse }).openapi('PaymentResult'),
		'Payment and updated invoice'
	)
});

const listAllPayments = createRoute({
	method: 'get',
	path: '/payments',
	tags: ['payments'],
	summary: 'Live payments of the organisation (for overviews)',
	responses: okResponses(z.array(PaymentResponse), 'Payments')
});

const listPayments = createRoute({
	method: 'get',
	path: '/documents/{id}/payments',
	tags: ['payments'],
	summary: 'List live payments of an invoice',
	request: { params: idParam },
	responses: okResponses(z.array(PaymentResponse), 'Payments')
});

const deletePaymentRoute = createRoute({
	method: 'delete',
	path: '/payments/{id}',
	tags: ['payments'],
	summary: 'Remove a payment (soft delete) and re-derive the invoice status',
	request: { params: idParam },
	responses: okResponses(DocumentResponse, 'Updated invoice')
});

const postReminder = createRoute({
	method: 'post',
	path: '/documents/{id}/reminders',
	tags: ['reminders'],
	summary: 'Create the next reminder for an overdue invoice',
	request: {
		params: idParam,
		...body(named(CreateReminderInputSchema.omit({ documentId: true }), 'CreateReminderInput'))
	},
	responses: createdResponses(ReminderResponse, 'Created reminder')
});

const listReminders = createRoute({
	method: 'get',
	path: '/documents/{id}/reminders',
	tags: ['reminders'],
	summary: 'List reminders of an invoice',
	request: { params: idParam },
	responses: okResponses(z.array(ReminderResponse), 'Reminders')
});

export const documentsRouter = createRouter()
	.openapi(listDocuments, async (c) => {
		const { type } = c.req.valid('query');
		return c.json(await c.var.ctx.repos.documents.list(c.var.scope, type ? { type } : {}), 200);
	})
	.openapi(deleteDocumentRoute, async (c) => {
		const result = await deleteDraftDocument(c.var.ctx, c.var.scope, {
			documentId: c.req.valid('param').id
		});
		return respond(c, result.ok ? ok({ ok: true as const }) : err(result.error), 200);
	})
	.openapi(pdfRoute, async (c) => {
		const result = await documentPdfBytes(c.var.ctx, c.var.scope, {
			documentId: c.req.valid('param').id
		});
		if (!result.ok) return fail(c, result.error);
		const loaded = await loadDocument(c.var.ctx, c.var.scope, c.req.valid('param').id);
		const name = loaded.ok && loaded.value.number ? loaded.value.number : 'entwurf';
		return c.body(result.value as unknown as ArrayBuffer, 200, {
			'content-type': 'application/pdf',
			'content-disposition': `inline; filename="${name}.pdf"`,
			'cache-control': 'private, no-store'
		}) as never;
	})
	.openapi(reminderPdfRoute, async (c) => {
		const { id, reminderId } = c.req.valid('param');
		const result = await reminderPdfBytes(c.var.ctx, c.var.scope, { documentId: id, reminderId });
		if (!result.ok) return fail(c, result.error);
		return c.body(result.value as unknown as ArrayBuffer, 200, {
			'content-type': 'application/pdf',
			'cache-control': 'private, no-store'
		}) as never;
	})
	.openapi(receiptPdfRoute, async (c) => {
		const { id, paymentId } = c.req.valid('param');
		const result = await receiptPdfBytes(c.var.ctx, c.var.scope, { documentId: id, paymentId });
		if (!result.ok) return fail(c, result.error);
		return c.body(result.value as unknown as ArrayBuffer, 200, {
			'content-type': 'application/pdf',
			'cache-control': 'private, no-store'
		}) as never;
	})
	.openapi(billTimeRoute, async (c) =>
		respond(
			c,
			await addTimeEntriesToDraft(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(postDocument, async (c) =>
		respond(c, await createDocument(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(getDocument, async (c) => {
		const loaded = await loadDocument(c.var.ctx, c.var.scope, c.req.valid('param').id);
		if (!loaded.ok) return fail(c, loaded.error);
		const lines = await c.var.ctx.repos.documentLines.listByDocument(c.var.scope, loaded.value.id);
		return c.json({ document: loaded.value, lines }, 200);
	})
	.openapi(patchDocument, async (c) =>
		respond(
			c,
			await updateDraftDocument(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(finalizeRoute, async (c) =>
		respond(
			c,
			await finalizeDocument(c.var.ctx, c.var.scope, { documentId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(acceptRoute, async (c) =>
		respond(
			c,
			await acceptOffer(c.var.ctx, c.var.scope, { documentId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(rejectRoute, async (c) =>
		respond(
			c,
			await rejectOffer(c.var.ctx, c.var.scope, { documentId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(cancelRoute, async (c) =>
		respond(
			c,
			await cancelDocument(c.var.ctx, c.var.scope, { documentId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(deriveRoute, async (c) =>
		respond(
			c,
			await deriveDocument(c.var.ctx, c.var.scope, {
				sourceId: c.req.valid('param').id,
				type: c.req.valid('json').type
			}),
			201
		)
	)
	.openapi(creditNoteRoute, async (c) =>
		respond(
			c,
			await createCreditNote(c.var.ctx, c.var.scope, { invoiceId: c.req.valid('param').id }),
			201
		)
	)
	.openapi(postPayment, async (c) =>
		respond(
			c,
			await recordPayment(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(listAllPayments, async (c) =>
		c.json(await c.var.ctx.repos.payments.list(c.var.scope), 200)
	)
	.openapi(listPayments, async (c) => {
		const loaded = await loadDocument(c.var.ctx, c.var.scope, c.req.valid('param').id);
		if (!loaded.ok) return fail(c, loaded.error);
		const payments = await c.var.ctx.repos.payments.listByDocument(c.var.scope, loaded.value.id);
		return c.json(
			payments.filter((p) => p.deletedAt === null),
			200
		);
	})
	.openapi(deletePaymentRoute, async (c) =>
		respond(
			c,
			await deletePayment(c.var.ctx, c.var.scope, { paymentId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(postReminder, async (c) =>
		respond(
			c,
			await createReminder(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				documentId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(listReminders, async (c) => {
		const loaded = await loadDocument(c.var.ctx, c.var.scope, c.req.valid('param').id);
		if (!loaded.ok) return fail(c, loaded.error);
		return c.json(
			await c.var.ctx.repos.reminders.listByDocument(c.var.scope, loaded.value.id),
			200
		);
	});
