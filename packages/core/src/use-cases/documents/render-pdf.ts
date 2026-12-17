import type { Uuid } from '../../shared/ids';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { Document } from '../../documents/document';
import { buildClientSnapshot, buildSenderSnapshot } from '../../documents/snapshots';
import type { StoredFile } from '../../crosscutting/files';
import type { Scope, UseCaseContext } from '../../ports';
import { renderDocumentPdf, type DocumentPdfInput } from '../../pdf';
import { loadDocument, loadPipeline, touch } from '../shared';
import { ensureReminderPdf, reminderPdfBytes } from './render-extras';

export async function loadLogo(
	ctx: UseCaseContext,
	scope: Scope,
	fileId: string | null
): Promise<Uint8Array | null> {
	if (!fileId) return null;
	try {
		const stored = await ctx.files.get(scope, fileId as Uuid);
		return stored?.bytes ?? null;
	} catch {
		// A missing or unreadable logo never blocks a document.
		return null;
	}
}

/**
 * Numbers of related documents for the metadata block. Credit notes name the
 * invoice they correct; delivery notes name their source offer and the invoice
 * only when exactly one live invoice derives from the same offer.
 */
export async function relatedNumbers(
	ctx: UseCaseContext,
	scope: Scope,
	document: Document
): Promise<DocumentPdfInput['related']> {
	if (document.type === 'credit_note') {
		const corrected = await ctx.repos.documents.findById(scope, document.correctsDocumentId);
		return { invoiceNumber: corrected?.number ?? null };
	}
	if (document.type === 'delivery_note') {
		const offer = document.sourceDocumentId
			? await ctx.repos.documents.findById(scope, document.sourceDocumentId)
			: null;
		const siblings = await ctx.repos.documents.listByPipeline(scope, document.pipelineId);
		const invoices = siblings.filter(
			(d) =>
				d.type === 'invoice' &&
				d.deletedAt === null &&
				d.number !== null &&
				d.sourceDocumentId === document.sourceDocumentId
		);
		return {
			offerNumber: offer?.type === 'offer' ? offer.number : null,
			invoiceNumber: invoices.length === 1 ? (invoices[0]?.number ?? null) : null
		};
	}
	return undefined;
}

/**
 * Renders the PDF of a finalized document once and freezes it on the document
 * (Invariante 1 and 11: the customer got exactly this file). Called by finalize;
 * callable again to repair a missing upload. A second call returns the stored file.
 */
export async function ensureDocumentPdf(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid }
): Promise<Result<StoredFile>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	return ensurePdfFor(ctx, scope, loaded.value);
}

/** The PDF as its snapshots say it looks, without storing anything. */
async function renderFinalized(
	ctx: UseCaseContext,
	scope: Scope,
	document: Document
): Promise<Result<Uint8Array>> {
	if (document.finalizedAt === null || !document.senderSnapshot || !document.clientSnapshot) {
		return err(domainError('precondition_failed', 'Only finalized documents get a frozen PDF'));
	}
	const pipeline = await loadPipeline(ctx, scope, document.pipelineId);
	if (!pipeline.ok) return pipeline;
	const lines = await ctx.repos.documentLines.listByDocument(scope, document.id);
	return renderDocumentPdf({
		document,
		lines,
		title: pipeline.value.title,
		sender: document.senderSnapshot,
		client: document.clientSnapshot,
		logo: await loadLogo(ctx, scope, document.senderSnapshot.logoFileId),
		related: await relatedNumbers(ctx, scope, document)
	});
}

export async function ensurePdfFor(
	ctx: UseCaseContext,
	scope: Scope,
	document: Document
): Promise<Result<StoredFile>> {
	if (document.finalizedAt === null || !document.senderSnapshot || !document.clientSnapshot) {
		return err(domainError('precondition_failed', 'Only finalized documents get a frozen PDF'));
	}
	if (document.pdfFileId) {
		const existing = await ctx.files.get(scope, document.pdfFileId);
		if (existing) return ok(existing.file);
		return err(
			domainError('not_found', 'The frozen PDF is missing from storage', {
				fileId: document.pdfFileId
			})
		);
	}

	const rendered = await renderFinalized(ctx, scope, document);
	if (!rendered.ok) return rendered;

	const file = await ctx.files.put(scope, {
		kind: 'document_pdf',
		bytes: rendered.value,
		mime: 'application/pdf',
		name: `${document.number ?? document.id}.pdf`
	});
	try {
		await ctx.repos.documents.update(scope, touch(ctx, { ...document, pdfFileId: file.id }));
	} catch (error) {
		// Someone else may have attached a PDF meanwhile; keep theirs, drop ours
		// (on Supabase ours stays behind unused: frozen PDFs cannot be deleted there).
		const current = await ctx.repos.documents.findById(scope, document.id);
		await ctx.files.delete(scope, file.id);
		if (current?.pdfFileId) {
			const theirs = await ctx.files.get(scope, current.pdfFileId);
			if (theirs) return ok(theirs.file);
		}
		throw error;
	}
	return ok(file);
}

/**
 * PDF bytes for the UI, never writing: the frozen file for finalized documents, a
 * rendering from the snapshots for finalized documents without one (migrated, until
 * the migration's PDF step), a fresh preview from the live data for drafts.
 */
export async function documentPdfBytes(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid }
): Promise<Result<Uint8Array>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const document = loaded.value;

	if (document.finalizedAt !== null) {
		if (!document.pdfFileId) return renderFinalized(ctx, scope, document);
		const stored = await ctx.files.get(scope, document.pdfFileId);
		if (!stored)
			return err(
				domainError('not_found', 'The frozen PDF is missing from storage', {
					fileId: document.pdfFileId
				})
			);
		return ok(stored.bytes);
	}

	const pipeline = await loadPipeline(ctx, scope, document.pipelineId);
	if (!pipeline.ok) return pipeline;
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	const client = await ctx.repos.clients.findById(scope, pipeline.value.clientId);
	if (!client) return err(domainError('not_found', 'Client not found'));
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	const contacts = await ctx.repos.contactPersons.listByClient(scope, client.id);
	const sender = buildSenderSnapshot(organisation, member);
	const lines = await ctx.repos.documentLines.listByDocument(scope, document.id);
	return renderDocumentPdf({
		document,
		lines,
		title: pipeline.value.title,
		sender,
		client: buildClientSnapshot(client, contacts.find((c) => c.isPrimary) ?? null),
		logo: await loadLogo(ctx, scope, sender.logoFileId),
		related: await relatedNumbers(ctx, scope, document),
		preview: true
	});
}

/** The ids travel in the URL of a GET, which has a length limit. */
const REMINDER_LOOKUP_CHUNK = 100;

export interface MissingPdfReport {
	documents: number;
	reminders: number;
	failures: { kind: 'document' | 'reminder'; id: Uuid; code: string }[];
}

/**
 * Migration step: freezes every finalized document and reminder that has no PDF yet.
 * With dryRun it renders the same files and stores nothing. One failure never stops
 * the run; failures are reported by id.
 */
export async function renderMissingPdfs(
	ctx: UseCaseContext,
	scope: Scope,
	options: { dryRun?: boolean }
): Promise<Result<MissingPdfReport>> {
	const report: MissingPdfReport = { documents: 0, reminders: 0, failures: [] };
	const attempt = async (
		kind: 'document' | 'reminder',
		id: Uuid,
		run: () => Promise<Result<unknown>>
	): Promise<boolean> => {
		try {
			const result = await run();
			if (result.ok) return true;
			report.failures.push({ kind, id, code: result.error.code });
		} catch {
			report.failures.push({ kind, id, code: 'exception' });
		}
		return false;
	};

	const finalized = (await ctx.repos.documents.list(scope)).filter(
		(d) => d.finalizedAt !== null && d.deletedAt === null
	);
	for (const document of finalized) {
		if (document.pdfFileId) continue;
		const done = await attempt('document', document.id, () =>
			options.dryRun ? renderFinalized(ctx, scope, document) : ensurePdfFor(ctx, scope, document)
		);
		if (done) report.documents += 1;
	}

	const invoiceIds = finalized.filter((d) => d.type === 'invoice').map((d) => d.id);
	for (let i = 0; i < invoiceIds.length; i += REMINDER_LOOKUP_CHUNK) {
		const chunk = invoiceIds.slice(i, i + REMINDER_LOOKUP_CHUNK);
		for (const reminder of await ctx.repos.reminders.listByDocuments(scope, chunk)) {
			if (reminder.pdfFileId) continue;
			const input = { documentId: reminder.documentId, reminderId: reminder.id };
			const done = await attempt('reminder', reminder.id, () =>
				options.dryRun ? reminderPdfBytes(ctx, scope, input) : ensureReminderPdf(ctx, scope, input)
			);
			if (done) report.reminders += 1;
		}
	}
	return ok(report);
}
