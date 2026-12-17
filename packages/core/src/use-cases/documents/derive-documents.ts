import type { Uuid } from '../../shared/ids';
import type { Document } from '../../documents/document';
import { domainError, err, type Result } from '../../shared/result';
import type { Scope, UseCaseContext } from '../../ports';
import { loadDocument } from '../shared';
import { linesToInput } from './build-lines';
import { createDocument, type DocumentWithLines } from './create-document';

/**
 * Invoice or delivery note derived from an offer: lines and texts are copied and may
 * be edited afterwards. Only a finalized offer becomes the draft's source; an invoice
 * may also start from an offer still in draft, which then stays unrelated to it. A draft
 * with billed time is refused: its entries would stay on its lines and could be billed
 * a second time (Invariante 10).
 */
export async function createDocumentFromOffer(
	ctx: UseCaseContext,
	scope: Scope,
	input: { offerId: Uuid; type: 'invoice' | 'delivery_note' }
): Promise<Result<DocumentWithLines>> {
	const loaded = await loadDocument(ctx, scope, input.offerId);
	if (!loaded.ok) return loaded;
	const offer = loaded.value;
	if (offer.type !== 'offer') {
		return err(domainError('validation', 'Source must be an offer', { type: offer.type }));
	}
	if (offer.finalizedAt === null && input.type !== 'invoice') {
		return err(
			domainError('precondition_failed', 'Finalize the offer before deriving documents from it')
		);
	}
	const lines = await ctx.repos.documentLines.listByDocument(scope, offer.id);
	if (offer.finalizedAt === null) {
		const billed = await ctx.repos.timeEntries.listByDocumentLines(
			scope,
			lines.map((l) => l.id)
		);
		if (billed.length > 0) {
			return err(
				domainError('precondition_failed', 'A draft offer with billed time cannot be copied', {
					hint: 'Die Offerte enthält verrechnete Zeit. Finalisiere die Offerte zuerst oder entferne die Zeitpositionen.'
				})
			);
		}
	}
	return createDocument(ctx, scope, {
		pipelineId: offer.pipelineId,
		type: input.type,
		lines: linesToInput(lines, { withoutPrices: input.type === 'delivery_note' }),
		intro: offer.intro,
		notes: offer.notes,
		terms: offer.terms,
		discountPct: offer.discountPct,
		discountName: offer.discountName,
		...(offer.finalizedAt === null ? {} : { sourceDocumentId: offer.id })
	});
}

/** An offer written after the invoice, with the same lines and texts. */
async function createOfferFromInvoice(
	ctx: UseCaseContext,
	scope: Scope,
	invoice: Document
): Promise<Result<DocumentWithLines>> {
	const lines = await ctx.repos.documentLines.listByDocument(scope, invoice.id);
	return createDocument(ctx, scope, {
		pipelineId: invoice.pipelineId,
		type: 'offer',
		lines: linesToInput(lines),
		intro: invoice.intro,
		notes: invoice.notes,
		terms: invoice.terms,
		discountPct: invoice.discountPct,
		discountName: invoice.discountName
	});
}

export const DERIVABLE_TYPES = ['offer', 'invoice', 'delivery_note'] as const;

/** A new draft in the same Vorgang with the lines of an existing document. */
export async function deriveDocument(
	ctx: UseCaseContext,
	scope: Scope,
	input: { sourceId: Uuid; type: (typeof DERIVABLE_TYPES)[number] }
): Promise<Result<DocumentWithLines>> {
	const loaded = await loadDocument(ctx, scope, input.sourceId);
	if (!loaded.ok) return loaded;
	const source = loaded.value;
	if (source.type === 'offer' && input.type !== 'offer') {
		return createDocumentFromOffer(ctx, scope, { offerId: source.id, type: input.type });
	}
	if (source.type === 'invoice' && input.type === 'offer') {
		return createOfferFromInvoice(ctx, scope, source);
	}
	return err(
		domainError('validation', 'This document cannot be derived from that one', {
			source: source.type,
			type: input.type
		})
	);
}

/** Invariante 9: a sent invoice is never edited; a credit note corrects it. */
export async function createCreditNote(
	ctx: UseCaseContext,
	scope: Scope,
	input: { invoiceId: Uuid }
): Promise<Result<DocumentWithLines>> {
	const loaded = await loadDocument(ctx, scope, input.invoiceId);
	if (!loaded.ok) return loaded;
	const invoice = loaded.value;
	if (invoice.type !== 'invoice') {
		return err(domainError('validation', 'Credit notes correct invoices', { type: invoice.type }));
	}
	const lines = await ctx.repos.documentLines.listByDocument(scope, invoice.id);
	return createDocument(ctx, scope, {
		pipelineId: invoice.pipelineId,
		type: 'credit_note',
		lines: linesToInput(lines),
		discountPct: invoice.discountPct,
		discountName: invoice.discountName,
		correctsDocumentId: invoice.id,
		sourceDocumentId: invoice.id
	});
}
