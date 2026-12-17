import { isoDateYear, toIsoDateTime } from '../../shared/dates';
import { domainError, err, ok, type Result } from '../../shared/result';
import { finalizeSetupStep, organisationProblems } from '../../setup/progress';
import { paymentReferenceFor } from '../../documents/defaults';
import type { Document } from '../../documents/document';
import { buildClientSnapshot, buildSenderSnapshot } from '../../documents/snapshots';
import { transition } from '../../documents/status';
import { ensurePdfFor } from './render-pdf';
import type { Scope, UseCaseContext } from '../../ports';
import {
	DOCUMENT_TYPE_LABELS_DE,
	loadDocument,
	loadPipeline,
	logSystemActivity,
	refreshPipelineStatus,
	requireDraft,
	touch
} from '../shared';

/**
 * Finalizing freezes a draft (Invariante 1): the number is allocated now
 * (Invariante 2), sender and client are snapshotted (Invariante 11), invoices get
 * their payment reference (Invariante 7) and the status leaves `draft`.
 * The PDF is rendered right here from the frozen document and attached once.
 */
export async function finalizeDocument(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Document['id'] }
): Promise<Result<Document>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const draft = requireDraft(loaded.value);
	if (!draft.ok) return draft;
	const document = draft.value;

	if (document.status !== 'draft') {
		return err(
			domainError('invalid_transition', 'Only drafts can be finalized', { status: document.status })
		);
	}

	const lines = await ctx.repos.documentLines.listByDocument(scope, document.id);
	if (lines.length === 0) {
		return err(domainError('precondition_failed', 'A document needs at least one line'));
	}

	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));

	const pipeline = await loadPipeline(ctx, scope, document.pipelineId);
	if (!pipeline.ok) return pipeline;
	const client = await ctx.repos.clients.findById(scope, pipeline.value.clientId);
	if (!client) return err(domainError('not_found', 'Client not found'));

	const needed = { forInvoice: document.type === 'invoice' };
	const problems = organisationProblems(organisation, needed);
	if (problems.length > 0) {
		return err(
			domainError('precondition_failed', 'Organisation data is incomplete for finalizing', {
				problems,
				setupStep: finalizeSetupStep(organisation, needed)
			})
		);
	}

	const nextStatus = FIRST_STATUS_AFTER_DRAFT[document.type];
	const moved = transition(document.type, document.status, nextStatus);
	if (!moved.ok) return moved;

	const contacts = await ctx.repos.contactPersons.listByClient(scope, client.id);
	const primary = contacts.find((c) => c.isPrimary) ?? null;
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	const senderSnapshot = buildSenderSnapshot(organisation, member);
	const clientSnapshot = buildClientSnapshot(client, primary);

	const allocation = await ctx.repos.numberSequences.allocate(
		scope,
		document.type,
		isoDateYear(document.issueDate)
	);
	if (!allocation.ok) return allocation;
	const allocated = allocation.value;
	const now = toIsoDateTime(ctx.clock.now());

	const frozen = {
		...document,
		number: allocated.number,
		senderSnapshot,
		clientSnapshot,
		finalizedAt: now
	};

	let finalized: Document;
	switch (frozen.type) {
		case 'offer':
			finalized = { ...frozen, status: 'sent', sentAt: now };
			break;
		case 'invoice': {
			const reference = paymentReferenceFor(organisation.ibanKind, {
				issueDate: frozen.issueDate,
				sequenceValue: allocated.value
			});
			finalized = {
				...frozen,
				status: 'sent',
				sentAt: now,
				qrReferenceType: reference.type,
				qrReference: reference.reference
			};
			break;
		}
		case 'delivery_note':
			finalized = { ...frozen, status: 'delivered', deliveredAt: now };
			break;
		case 'credit_note':
			finalized = { ...frozen, status: 'issued' };
			break;
	}

	const stamped = touch(ctx, finalized);
	await ctx.repos.documents.update(scope, stamped);
	// Datenmodell: rendered once at finalization, then frozen (pdf_file_id).
	const pdf = await ensurePdfFor(ctx, scope, stamped);
	if (!pdf.ok) return pdf;
	const withPdf = { ...stamped, pdfFileId: pdf.value.id } as Document;
	await refreshPipelineStatus(ctx, scope, document.pipelineId);
	await logSystemActivity(ctx, scope, {
		clientId: client.id,
		documentId: document.id,
		content: `${DOCUMENT_TYPE_LABELS_DE[document.type]} ${allocated.number} erstellt`
	});
	return ok(withPdf);
}

const FIRST_STATUS_AFTER_DRAFT = {
	offer: 'sent',
	invoice: 'sent',
	delivery_note: 'delivered',
	credit_note: 'issued'
} as const;
