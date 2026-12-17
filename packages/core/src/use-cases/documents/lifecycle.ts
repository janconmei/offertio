import { toIsoDateTime } from '../../shared/dates';
import type { Uuid } from '../../shared/ids';
import { domainError, err, ok, type Result } from '../../shared/result';
import type { Document, Offer } from '../../documents/document';
import { isOfferExpired, transition } from '../../documents/status';
import type { Scope, UseCaseContext } from '../../ports';
import {
	DOCUMENT_TYPE_LABELS_DE,
	loadDocument,
	loadPipeline,
	logSystemActivity,
	refreshPipelineStatus,
	touch
} from '../shared';

async function loadOffer(
	ctx: UseCaseContext,
	scope: Scope,
	documentId: Uuid
): Promise<Result<Offer>> {
	const loaded = await loadDocument(ctx, scope, documentId);
	if (!loaded.ok) return loaded;
	if (loaded.value.type !== 'offer') {
		return err(domainError('validation', 'Not an offer', { type: loaded.value.type }));
	}
	return ok(loaded.value);
}

async function persistStatusChange(
	ctx: UseCaseContext,
	scope: Scope,
	document: Document,
	activity: string
): Promise<Document> {
	const stamped = touch(ctx, document);
	await ctx.repos.documents.update(scope, stamped);
	await refreshPipelineStatus(ctx, scope, document.pipelineId);
	const pipeline = await loadPipeline(ctx, scope, document.pipelineId);
	if (pipeline.ok) {
		await logSystemActivity(ctx, scope, {
			clientId: pipeline.value.clientId,
			documentId: document.id,
			content: activity
		});
	}
	return stamped;
}

export async function acceptOffer(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid }
): Promise<Result<Offer>> {
	const offer = await loadOffer(ctx, scope, input.documentId);
	if (!offer.ok) return offer;
	const moved = transition('offer', offer.value.status, 'accepted');
	if (!moved.ok) return moved;
	const updated: Offer = {
		...offer.value,
		status: 'accepted',
		acceptedAt: toIsoDateTime(ctx.clock.now())
	};
	return ok(
		(await persistStatusChange(
			ctx,
			scope,
			updated,
			`Offerte ${updated.number ?? ''} angenommen`
		)) as Offer
	);
}

export async function rejectOffer(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid }
): Promise<Result<Offer>> {
	const offer = await loadOffer(ctx, scope, input.documentId);
	if (!offer.ok) return offer;
	const moved = transition('offer', offer.value.status, 'rejected');
	if (!moved.ok) return moved;
	const updated: Offer = {
		...offer.value,
		status: 'rejected',
		rejectedAt: toIsoDateTime(ctx.clock.now())
	};
	return ok(
		(await persistStatusChange(
			ctx,
			scope,
			updated,
			`Offerte ${updated.number ?? ''} abgelehnt`
		)) as Offer
	);
}

/** Offers from draft or sent, invoices only from draft; anything later needs a credit note. */
export async function cancelDocument(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: Uuid }
): Promise<Result<Document>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const document = loaded.value;
	if (document.type !== 'offer' && document.type !== 'invoice') {
		return err(
			domainError('invalid_transition', 'Only offers and invoices can be cancelled', {
				type: document.type
			})
		);
	}
	const moved = transition(document.type, document.status, 'cancelled');
	if (!moved.ok) return moved;
	const updated = { ...document, status: 'cancelled' } as Document;
	const label = `${DOCUMENT_TYPE_LABELS_DE[document.type]} ${document.number ?? ''}`.trim();
	return ok(await persistStatusChange(ctx, scope, updated, `${label} storniert`));
}

/** Sweep: sent offers past valid_until become expired (Status je Typ, Offerte). */
export async function expireOffers(ctx: UseCaseContext, scope: Scope): Promise<Result<Offer[]>> {
	const today = ctx.clock.today();
	const candidates = await ctx.repos.documents.listSentOffersValidBefore(scope, today);
	const expired: Offer[] = [];
	for (const document of candidates) {
		if (document.type !== 'offer' || !isOfferExpired(document.status, document.validUntil, today))
			continue;
		const moved = transition('offer', document.status, 'expired');
		if (!moved.ok) continue;
		const updated: Offer = { ...document, status: 'expired' };
		expired.push(
			(await persistStatusChange(
				ctx,
				scope,
				updated,
				`Offerte ${updated.number ?? ''} abgelaufen`
			)) as Offer
		);
	}
	return ok(expired);
}
