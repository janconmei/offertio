import { toIsoDateTime } from '../../shared/dates';
import { rappen } from '../../shared/money';
import { domainError, err, ok, type Result } from '../../shared/result';
import {
	defaultValidUntil,
	dueDateFor,
	resolveDocumentLanguage,
	resolvePaymentTermsDays
} from '../../documents/defaults';
import type { Document, DocumentLine } from '../../documents/document';
import type { Scope, UseCaseContext } from '../../ports';
import { loadPipeline, verifyLineReferences, refreshPipelineStatus } from '../shared';
import { buildLines } from './build-lines';
import type { CreateDocumentInput } from './inputs';

export interface DocumentWithLines {
	document: Document;
	lines: DocumentLine[];
}

/**
 * Creates a draft inside a pipeline. VAT liability is snapshotted now
 * (Invariante 5); totals are computed by the core and stored (Invariante 4).
 */
export async function createDocument(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateDocumentInput
): Promise<Result<DocumentWithLines>> {
	const pipeline = await loadPipeline(ctx, scope, input.pipelineId);
	if (!pipeline.ok) return pipeline;

	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));

	const client = await ctx.repos.clients.findById(scope, pipeline.value.clientId);
	if (!client)
		return err(domainError('not_found', 'Client not found', { clientId: pipeline.value.clientId }));

	if (input.type === 'credit_note') {
		if (!input.correctsDocumentId) {
			return err(domainError('validation', 'A credit note needs correctsDocumentId'));
		}
		const corrected = await ctx.repos.documents.findById(scope, input.correctsDocumentId);
		if (!corrected || corrected.type !== 'invoice') {
			return err(
				domainError('not_found', 'Corrected invoice not found', {
					documentId: input.correctsDocumentId
				})
			);
		}
		if (corrected.finalizedAt === null || corrected.status === 'cancelled') {
			return err(
				domainError('precondition_failed', 'Only finalized invoices can be corrected', {
					status: corrected.status
				})
			);
		}
	}

	const references = await verifyLineReferences(ctx, scope, input.lines);
	if (!references.ok) return references;

	const now = toIsoDateTime(ctx.clock.now());
	const issueDate = input.issueDate ?? ctx.clock.today();
	const documentId = ctx.ids.next();
	const vatEnabled = organisation.vatLiable;
	const discountPct =
		input.discountPct === undefined ? (client.defaultDiscountPct ?? null) : input.discountPct;
	const discountName =
		input.discountName ?? (input.discountPct === undefined ? client.defaultDiscountName : null);

	const built = buildLines(input.lines, {
		ids: ctx.ids,
		now,
		organisationId: scope.organisationId,
		documentId,
		type: input.type,
		organisation,
		vatEnabled,
		discountPct
	});

	const language = resolveDocumentLanguage(organisation, client);
	/** A new document starts with the standard text; a derived one keeps its source's. */
	const defaultText = async (kind: 'intro' | 'terms', given: string | null | undefined) => {
		if (given !== undefined || input.sourceDocumentId) return given ?? null;
		const template = await ctx.repos.textTemplates.find(scope, kind, language);
		return template?.body.trim() || null;
	};

	const common = {
		id: documentId,
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		pipelineId: pipeline.value.id,
		number: null,
		issueDate,
		language,
		currency: organisation.currency,
		intro: await defaultText('intro', input.intro),
		notes: input.notes ?? null,
		terms: await defaultText('terms', input.terms),
		discountPct: input.type === 'delivery_note' ? null : discountPct,
		discountName: input.type === 'delivery_note' ? null : discountName,
		vatEnabled: input.type === 'delivery_note' ? false : vatEnabled,
		subtotal: built.totals.subtotal,
		discountAmount: built.totals.discountAmount,
		vatTotal: built.totals.vatTotal,
		roundingAmount: built.totals.roundingAmount,
		total: built.totals.total,
		vatBreakdown: built.totals.vatBreakdown,
		sourceDocumentId: input.sourceDocumentId ?? null,
		senderSnapshot: null,
		clientSnapshot: null,
		finalizedAt: null,
		sentAt: null,
		pdfFileId: null,
		createdBy: scope.memberId
	};

	let document: Document;
	switch (input.type) {
		case 'offer':
			document = {
				...common,
				type: 'offer',
				status: 'draft',
				validUntil: input.validUntil ?? defaultValidUntil(issueDate),
				acceptedAt: null,
				rejectedAt: null
			};
			break;
		case 'invoice': {
			const paymentTermsDays =
				input.paymentTermsDays ?? resolvePaymentTermsDays(organisation, client);
			document = {
				...common,
				type: 'invoice',
				status: 'draft',
				dueDate: dueDateFor(issueDate, paymentTermsDays),
				paymentTermsDays,
				qrReferenceType: null,
				qrReference: null
			};
			break;
		}
		case 'delivery_note':
			document = {
				...common,
				type: 'delivery_note',
				status: 'draft',
				subtotal: rappen(0),
				discountAmount: rappen(0),
				vatTotal: rappen(0),
				roundingAmount: rappen(0),
				total: rappen(0),
				vatBreakdown: [],
				deliveryDate: input.deliveryDate ?? issueDate,
				deliveryAddress: input.deliveryAddress ?? null,
				deliveredAt: null
			};
			break;
		case 'credit_note':
			document = {
				...common,
				type: 'credit_note',
				status: 'draft',
				correctsDocumentId: input.correctsDocumentId!
			};
			break;
	}

	await ctx.repos.documents.insert(scope, document);
	await ctx.repos.documentLines.replaceForDocument(scope, documentId, built.lines);
	await refreshPipelineStatus(ctx, scope, pipeline.value.id);

	return ok({ document, lines: built.lines });
}
