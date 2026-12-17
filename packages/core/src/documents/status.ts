import { compareIsoDate, type IsoDate } from '../shared/dates';
import type { Rappen } from '../shared/money';
import { domainError, err, ok, type Result } from '../shared/result';
import type { DocumentType } from '../entities/base';
import type {
	CreditNoteStatus,
	DeliveryNoteStatus,
	Document,
	DocumentStatus,
	InvoiceStatus,
	OfferStatus,
	PipelineStatus
} from './document';

/**
 * Status machines (docs/datenmodell.md, "Status je Typ"). The UI never sets a
 * status; it triggers actions, and use-cases call these transitions.
 */
const OFFER_TRANSITIONS: Record<OfferStatus, readonly OfferStatus[]> = {
	draft: ['sent', 'cancelled'],
	sent: ['accepted', 'rejected', 'expired', 'cancelled'],
	accepted: [],
	rejected: [],
	// A customer may still say yes after the validity lapsed (decision 29).
	expired: ['accepted'],
	cancelled: []
};

const INVOICE_TRANSITIONS: Record<InvoiceStatus, readonly InvoiceStatus[]> = {
	draft: ['sent', 'cancelled'],
	sent: ['partially_paid', 'paid'],
	partially_paid: ['paid', 'sent'],
	paid: ['partially_paid', 'sent'],
	cancelled: []
};

const DELIVERY_NOTE_TRANSITIONS: Record<DeliveryNoteStatus, readonly DeliveryNoteStatus[]> = {
	draft: ['delivered'],
	delivered: []
};

const CREDIT_NOTE_TRANSITIONS: Record<CreditNoteStatus, readonly CreditNoteStatus[]> = {
	draft: ['issued'],
	issued: []
};

type TransitionTable = Record<string, readonly string[]>;

function tableFor(type: DocumentType): TransitionTable {
	switch (type) {
		case 'offer':
			return OFFER_TRANSITIONS;
		case 'invoice':
			return INVOICE_TRANSITIONS;
		case 'delivery_note':
			return DELIVERY_NOTE_TRANSITIONS;
		case 'credit_note':
			return CREDIT_NOTE_TRANSITIONS;
	}
}

export function canTransition(
	type: DocumentType,
	from: DocumentStatus,
	to: DocumentStatus
): boolean {
	return tableFor(type)[from]?.includes(to) ?? false;
}

/** A no-op transition (from === to) is fine: use-cases re-derive statuses idempotently. */
export function transition<S extends DocumentStatus>(
	type: DocumentType,
	from: S,
	to: S
): Result<S> {
	if (from === to) return ok(to);
	if (!canTransition(type, from, to)) {
		return err(
			domainError('invalid_transition', `${type}: ${from} -> ${to} is not allowed`, {
				type,
				from,
				to
			})
		);
	}
	return ok(to);
}

/** No outgoing edges. Note `paid` can still move back when a payment is removed. */
export function hasOutgoingTransitions(type: DocumentType, status: DocumentStatus): boolean {
	return (tableFor(type)[status]?.length ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Derived states (never stored)
// ---------------------------------------------------------------------------

/** Invariante 8: the invoice status follows the payments. */
export function deriveInvoiceStatus(
	current: InvoiceStatus,
	total: Rappen,
	paid: Rappen
): InvoiceStatus {
	if (current === 'draft' || current === 'cancelled') return current;
	if (paid >= total) return 'paid';
	if (paid > 0) return 'partially_paid';
	return 'sent';
}

export function isInvoiceOverdue(status: InvoiceStatus, dueDate: IsoDate, today: IsoDate): boolean {
	return (status === 'sent' || status === 'partially_paid') && compareIsoDate(dueDate, today) < 0;
}

/** What the UI shows: the stored status, or `overdue` when the due date has passed. */
export type InvoiceDisplayStatus = InvoiceStatus | 'overdue';

export function invoiceDisplayStatus(
	status: InvoiceStatus,
	dueDate: IsoDate,
	today: IsoDate
): InvoiceDisplayStatus {
	return isInvoiceOverdue(status, dueDate, today) ? 'overdue' : status;
}

/** An offer that was sent and whose validity lapsed. The core persists `expired` via a use-case. */
export function isOfferExpired(status: OfferStatus, validUntil: IsoDate, today: IsoDate): boolean {
	return status === 'sent' && compareIsoDate(validUntil, today) < 0;
}

export function offerDisplayStatus(
	status: OfferStatus,
	validUntil: IsoDate,
	today: IsoDate
): OfferStatus {
	return isOfferExpired(status, validUntil, today) ? 'expired' : status;
}

// ---------------------------------------------------------------------------
// Pipeline status, derived from its documents (like the old getOverallProgress)
// ---------------------------------------------------------------------------

type PipelineDocument = Pick<Document, 'type' | 'status' | 'deletedAt'> &
	Partial<Pick<Extract<Document, { type: 'invoice' }>, 'dueDate'>> &
	Partial<Pick<Extract<Document, { type: 'offer' }>, 'validUntil'>>;

export function derivePipelineStatus(
	documents: readonly PipelineDocument[],
	today: IsoDate
): PipelineStatus {
	const live = documents.filter((d) => d.deletedAt === null);
	if (live.length === 0) return 'draft';

	const attention = live.some((d) => {
		if (d.type === 'offer') {
			const status = offerDisplayStatus(d.status as OfferStatus, d.validUntil as IsoDate, today);
			return status === 'rejected' || status === 'expired';
		}
		if (d.type === 'invoice') {
			return isInvoiceOverdue(d.status as InvoiceStatus, d.dueDate as IsoDate, today);
		}
		return false;
	});
	if (attention) return 'needs_attention';

	const complete = live.every((d) => isComplete(d.type, d.status));
	if (complete) return 'completed';

	const allDraft = live.every((d) => d.status === 'draft');
	return allDraft ? 'draft' : 'in_progress';
}

function isComplete(type: DocumentType, status: DocumentStatus): boolean {
	switch (type) {
		case 'offer':
			return status === 'accepted' || status === 'cancelled';
		case 'invoice':
			return status === 'paid' || status === 'cancelled';
		case 'delivery_note':
			return status === 'delivered';
		case 'credit_note':
			return status === 'issued';
	}
}
