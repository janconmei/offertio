import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import {
	canTransition,
	deriveInvoiceStatus,
	derivePipelineStatus,
	invoiceDisplayStatus,
	isOfferExpired,
	hasOutgoingTransitions,
	offerDisplayStatus,
	transition
} from './status';

const today = isoDate('2026-03-01');

describe('offer transitions', () => {
	it('follows draft -> sent -> accepted | rejected | expired', () => {
		expect(canTransition('offer', 'draft', 'sent')).toBe(true);
		expect(canTransition('offer', 'sent', 'accepted')).toBe(true);
		expect(canTransition('offer', 'sent', 'rejected')).toBe(true);
		expect(canTransition('offer', 'sent', 'expired')).toBe(true);
		expect(canTransition('offer', 'draft', 'accepted')).toBe(false);
		expect(canTransition('offer', 'accepted', 'sent')).toBe(false);
	});

	it('lets an expired offer be accepted late, and nothing else', () => {
		expect(canTransition('offer', 'expired', 'accepted')).toBe(true);
		expect(canTransition('offer', 'expired', 'rejected')).toBe(false);
		expect(canTransition('offer', 'expired', 'sent')).toBe(false);
		expect(canTransition('offer', 'expired', 'cancelled')).toBe(false);
	});

	it('allows cancel only from draft or sent', () => {
		expect(canTransition('offer', 'draft', 'cancelled')).toBe(true);
		expect(canTransition('offer', 'sent', 'cancelled')).toBe(true);
		expect(canTransition('offer', 'accepted', 'cancelled')).toBe(false);
		expect(hasOutgoingTransitions('offer', 'accepted')).toBe(false);
		expect(hasOutgoingTransitions('offer', 'sent')).toBe(true);
	});
});

describe('invoice transitions', () => {
	it('cancels only from draft; after sending only a credit note corrects', () => {
		expect(canTransition('invoice', 'draft', 'cancelled')).toBe(true);
		expect(canTransition('invoice', 'sent', 'cancelled')).toBe(false);
		expect(canTransition('invoice', 'paid', 'cancelled')).toBe(false);
	});

	it('moves between sent, partially_paid and paid as payments come and go', () => {
		expect(canTransition('invoice', 'sent', 'partially_paid')).toBe(true);
		expect(canTransition('invoice', 'partially_paid', 'paid')).toBe(true);
		expect(canTransition('invoice', 'paid', 'partially_paid')).toBe(true);
		expect(canTransition('invoice', 'sent', 'draft')).toBe(false);
	});

	it('returns a typed error for a forbidden move', () => {
		const result = transition('invoice', 'sent', 'cancelled');
		expect(result.ok).toBe(false);
		if (!result.ok) {
			expect(result.error.code).toBe('invalid_transition');
			expect(result.error.details).toEqual({ type: 'invoice', from: 'sent', to: 'cancelled' });
		}
		expect(transition('invoice', 'draft', 'sent')).toEqual({ ok: true, value: 'sent' });
	});

	it('treats a no-op transition as success', () => {
		expect(transition('invoice', 'paid', 'paid').ok).toBe(true);
		expect(transition('offer', 'accepted', 'accepted').ok).toBe(true);
	});
});

describe('delivery note and credit note', () => {
	it('are two-state machines', () => {
		expect(canTransition('delivery_note', 'draft', 'delivered')).toBe(true);
		expect(canTransition('delivery_note', 'delivered', 'draft')).toBe(false);
		expect(canTransition('credit_note', 'draft', 'issued')).toBe(true);
		expect(canTransition('credit_note', 'issued', 'draft')).toBe(false);
	});
});

describe('deriveInvoiceStatus()', () => {
	const total = rappen(10000);

	it('follows the payments once sent', () => {
		expect(deriveInvoiceStatus('sent', total, rappen(0))).toBe('sent');
		expect(deriveInvoiceStatus('sent', total, rappen(2500))).toBe('partially_paid');
		expect(deriveInvoiceStatus('sent', total, rappen(10000))).toBe('paid');
		expect(deriveInvoiceStatus('sent', total, rappen(12000))).toBe('paid');
		expect(deriveInvoiceStatus('paid', total, rappen(0))).toBe('sent');
	});

	it('treats a zero-total invoice as paid once sent', () => {
		expect(deriveInvoiceStatus('sent', rappen(0), rappen(0))).toBe('paid');
	});

	it('leaves drafts and cancelled invoices alone', () => {
		expect(deriveInvoiceStatus('draft', total, rappen(10000))).toBe('draft');
		expect(deriveInvoiceStatus('cancelled', total, rappen(10000))).toBe('cancelled');
	});
});

describe('overdue and expired are computed, never stored', () => {
	it('marks sent or partially paid invoices overdue after the due date', () => {
		expect(invoiceDisplayStatus('sent', isoDate('2026-02-28'), today)).toBe('overdue');
		expect(invoiceDisplayStatus('partially_paid', isoDate('2026-02-28'), today)).toBe('overdue');
		expect(invoiceDisplayStatus('sent', isoDate('2026-03-01'), today)).toBe('sent');
		expect(invoiceDisplayStatus('paid', isoDate('2026-02-01'), today)).toBe('paid');
		expect(invoiceDisplayStatus('draft', isoDate('2026-02-01'), today)).toBe('draft');
	});

	it('marks sent offers expired after valid_until', () => {
		expect(isOfferExpired('sent', isoDate('2026-02-28'), today)).toBe(true);
		expect(isOfferExpired('sent', isoDate('2026-03-01'), today)).toBe(false);
		expect(isOfferExpired('draft', isoDate('2026-01-01'), today)).toBe(false);
		expect(offerDisplayStatus('accepted', isoDate('2026-01-01'), today)).toBe('accepted');
	});
});

describe('derivePipelineStatus()', () => {
	const offer = (status: string, validUntil = '2026-12-31') =>
		({ type: 'offer', status, validUntil, deletedAt: null }) as never;
	const invoice = (status: string, dueDate = '2026-12-31') =>
		({ type: 'invoice', status, dueDate, deletedAt: null }) as never;
	const deliveryNote = (status: string) =>
		({ type: 'delivery_note', status, deletedAt: null }) as never;

	it('is draft with no documents or only drafts', () => {
		expect(derivePipelineStatus([], today)).toBe('draft');
		expect(derivePipelineStatus([offer('draft'), invoice('draft')], today)).toBe('draft');
	});

	it('needs attention for rejected or expired offers and overdue invoices', () => {
		expect(derivePipelineStatus([offer('rejected')], today)).toBe('needs_attention');
		expect(derivePipelineStatus([offer('sent', '2026-01-01')], today)).toBe('needs_attention');
		expect(derivePipelineStatus([offer('accepted'), invoice('sent', '2026-02-01')], today)).toBe(
			'needs_attention'
		);
		expect(derivePipelineStatus([invoice('partially_paid', '2026-02-01')], today)).toBe(
			'needs_attention'
		);
	});

	it('is completed when every document reached its end state', () => {
		expect(
			derivePipelineStatus([offer('accepted'), invoice('paid'), deliveryNote('delivered')], today)
		).toBe('completed');
		expect(derivePipelineStatus([offer('cancelled'), invoice('paid')], today)).toBe('completed');
	});

	it('is in progress otherwise', () => {
		expect(derivePipelineStatus([offer('accepted'), invoice('sent')], today)).toBe('in_progress');
		expect(derivePipelineStatus([offer('sent')], today)).toBe('in_progress');
	});

	it('ignores trashed documents', () => {
		const trashed = {
			type: 'offer',
			status: 'rejected',
			validUntil: '2026-12-31',
			deletedAt: '2026-01-01T00:00:00Z'
		} as never;
		expect(derivePipelineStatus([trashed, invoice('paid')], today)).toBe('completed');
	});
});
