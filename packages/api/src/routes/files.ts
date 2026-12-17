import { createRoute, z } from '@hono/zod-openapi';
import {
	ExpenseSchema,
	OrganisationSchema,
	StoredFileSchema,
	UuidSchema,
	attachExpenseReceipt,
	detectMime,
	domainError,
	removeExpenseReceipt,
	removeOrganisationLogo,
	storedFileBytes,
	uploadOrganisationLogo
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { errorResponses, okResponses } from '../lib/errors';
import { named } from '../lib/schema';
import { fail, respond } from '../lib/respond';

/**
 * Binary uploads: the raw body is the file (no multipart), the type is detected
 * from its bytes by the core. Downloads stream the stored bytes with their mime.
 */
const binaryBody = {
	body: {
		content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } }
	}
};
const binaryResponses = {
	200: {
		description: 'File bytes',
		content: { 'application/octet-stream': { schema: z.string().openapi({ format: 'binary' }) } }
	},
	401: errorResponses[401],
	404: errorResponses[404]
};
const LogoResponse = z
	.object({
		organisation: named(OrganisationSchema, 'Organisation'),
		file: named(StoredFileSchema, 'StoredFile')
	})
	.openapi('LogoUpload');
const ReceiptResponse = z
	.object({ expense: named(ExpenseSchema, 'Expense'), file: named(StoredFileSchema, 'StoredFile') })
	.openapi('ReceiptUpload');

const putLogo = createRoute({
	method: 'put',
	path: '/organisation/logo',
	tags: ['files'],
	summary: 'Upload the organisation logo (PNG or JPEG, max 2 MB)',
	request: binaryBody,
	responses: okResponses(LogoResponse, 'Stored logo')
});
const getLogo = createRoute({
	method: 'get',
	path: '/organisation/logo',
	tags: ['files'],
	summary: 'The organisation logo',
	responses: binaryResponses
});
const deleteLogo = createRoute({
	method: 'delete',
	path: '/organisation/logo',
	tags: ['files'],
	summary: 'Remove the organisation logo',
	responses: okResponses(named(OrganisationSchema, 'Organisation'), 'Organisation without logo')
});
const putReceipt = createRoute({
	method: 'put',
	path: '/expenses/{id}/receipt',
	tags: ['files'],
	summary: 'Attach a receipt (PDF, PNG or JPEG, max 10 MB) to an expense',
	request: { params: z.object({ id: UuidSchema }), ...binaryBody },
	responses: okResponses(ReceiptResponse, 'Stored receipt')
});
const getReceipt = createRoute({
	method: 'get',
	path: '/expenses/{id}/receipt',
	tags: ['files'],
	summary: 'The receipt of an expense',
	request: { params: z.object({ id: UuidSchema }) },
	responses: binaryResponses
});
const deleteReceipt = createRoute({
	method: 'delete',
	path: '/expenses/{id}/receipt',
	tags: ['files'],
	summary: 'Remove the receipt of an expense',
	request: { params: z.object({ id: UuidSchema }) },
	responses: okResponses(named(ExpenseSchema, 'Expense'), 'Expense without receipt')
});

const MAX_UPLOAD = 10 * 1024 * 1024;

/**
 * Served files are typed by their bytes, never by a stored mime (rows can be written
 * through PostgREST directly). Unknown content downloads as an opaque attachment, and
 * nothing served here may run script on the app origin.
 */
function fileHeaders(bytes: Uint8Array, baseName: string): Record<string, string> {
	const mime = detectMime(bytes);
	const ext =
		mime === 'image/png'
			? 'png'
			: mime === 'image/jpeg'
				? 'jpg'
				: mime === 'application/pdf'
					? 'pdf'
					: 'bin';
	return {
		'content-type': mime ?? 'application/octet-stream',
		'content-disposition': `${mime ? 'inline' : 'attachment'}; filename="${baseName}.${ext}"`,
		'x-content-type-options': 'nosniff',
		'content-security-policy': "sandbox; default-src 'none'"
	};
}

async function readBody(c: { req: { raw: Request } }): Promise<Uint8Array | null> {
	const length = Number(c.req.raw.headers.get('content-length') ?? 0);
	if (length > MAX_UPLOAD) return null;
	const bytes = new Uint8Array(await c.req.raw.arrayBuffer());
	return bytes.byteLength > MAX_UPLOAD ? null : bytes;
}

const tooLarge = () => domainError('validation', 'Die Datei ist zu gross (max. 10 MB)');

function fileName(c: {
	req: { header: (name: string) => string | undefined };
}): string | undefined {
	const header = c.req.header('x-file-name');
	if (!header) return undefined;
	try {
		return decodeURIComponent(header).slice(0, 200);
	} catch {
		return header.slice(0, 200);
	}
}

export const filesRouter = createRouter()
	.openapi(putLogo, async (c) => {
		const bytes = await readBody(c);
		if (!bytes) return fail(c, tooLarge());
		const name = fileName(c);
		return respond(
			c,
			await uploadOrganisationLogo(c.var.ctx, c.var.scope, name ? { bytes, name } : { bytes }),
			200
		);
	})
	.openapi(getLogo, async (c) => {
		const organisation = await c.var.ctx.repos.organisations.findById(c.var.scope.organisationId);
		if (!organisation?.logoFileId) return fail(c, domainError('not_found', 'No logo'));
		const stored = await storedFileBytes(c.var.ctx, c.var.scope, organisation.logoFileId);
		if (!stored.ok) return fail(c, stored.error);
		return c.body(stored.value.bytes as unknown as ArrayBuffer, 200, {
			...fileHeaders(stored.value.bytes, 'logo'),
			'cache-control': 'private, max-age=300'
		}) as never;
	})
	.openapi(deleteLogo, async (c) =>
		respond(c, await removeOrganisationLogo(c.var.ctx, c.var.scope), 200)
	)
	.openapi(putReceipt, async (c) => {
		const bytes = await readBody(c);
		if (!bytes) return fail(c, tooLarge());
		const name = fileName(c);
		return respond(
			c,
			await attachExpenseReceipt(c.var.ctx, c.var.scope, {
				expenseId: c.req.valid('param').id,
				bytes,
				...(name ? { name } : {})
			}),
			200
		);
	})
	.openapi(getReceipt, async (c) => {
		const expense = await c.var.ctx.repos.expenses.findById(c.var.scope, c.req.valid('param').id);
		if (!expense?.receiptFileId) return fail(c, domainError('not_found', 'No receipt'));
		const stored = await storedFileBytes(c.var.ctx, c.var.scope, expense.receiptFileId);
		if (!stored.ok) return fail(c, stored.error);
		return c.body(stored.value.bytes as unknown as ArrayBuffer, 200, {
			...fileHeaders(stored.value.bytes, `beleg-${expense.date}`),
			'cache-control': 'private, no-store'
		}) as never;
	})
	.openapi(deleteReceipt, async (c) =>
		respond(
			c,
			await removeExpenseReceipt(c.var.ctx, c.var.scope, { expenseId: c.req.valid('param').id }),
			200
		)
	);
