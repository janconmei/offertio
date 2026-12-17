import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { isValidQrReference, isValidScorReference } from '../swiss/qr-reference';
import {
	defaultValidUntil,
	dueDateFor,
	paymentReferenceFor,
	resolveDocumentLanguage,
	resolvePaymentTermsDays
} from './defaults';

describe('document date defaults', () => {
	it('offers are valid 30 days, invoices due after the payment terms', () => {
		expect(defaultValidUntil(isoDate('2026-01-15'))).toBe('2026-02-14');
		expect(dueDateFor(isoDate('2026-01-15'), 30)).toBe('2026-02-14');
		expect(dueDateFor(isoDate('2026-01-15'), 0)).toBe('2026-01-15');
	});

	it('prefers client defaults over organisation defaults', () => {
		expect(
			resolvePaymentTermsDays({ defaultPaymentTermsDays: 30 }, { defaultPaymentTermsDays: 10 })
		).toBe(10);
		expect(
			resolvePaymentTermsDays({ defaultPaymentTermsDays: 30 }, { defaultPaymentTermsDays: null })
		).toBe(30);
		expect(resolvePaymentTermsDays({ defaultPaymentTermsDays: 30 }, null)).toBe(30);
		expect(resolveDocumentLanguage({ language: 'de' }, { language: 'fr' })).toBe('fr');
		expect(resolveDocumentLanguage({ language: 'de' }, { language: null })).toBe('de');
	});
});

describe('paymentReferenceFor()', () => {
	const invoice = { issueDate: isoDate('2026-02-01'), sequenceValue: 7 };

	it('builds a valid QRR for QR-IBANs', () => {
		const ref = paymentReferenceFor('qr_iban', invoice);
		expect(ref.type).toBe('QRR');
		expect(ref.reference).toHaveLength(27);
		expect(ref.reference?.startsWith('0000000000002026')).toBe(true);
		expect(isValidQrReference(ref.reference ?? '')).toBe(true);
	});

	it('builds a valid SCOR for plain IBANs', () => {
		const ref = paymentReferenceFor('iban', invoice);
		expect(ref.type).toBe('SCOR');
		expect(ref.reference).toMatch(/^RF\d{2}20260000000007$/);
		expect(isValidScorReference(ref.reference ?? '')).toBe(true);
	});

	it('is NON without an IBAN', () => {
		expect(paymentReferenceFor(null, invoice)).toEqual({ type: 'NON', reference: null });
	});

	it('differs per invoice, independent of the number format', () => {
		const a = paymentReferenceFor('qr_iban', invoice).reference;
		const b = paymentReferenceFor('qr_iban', { ...invoice, sequenceValue: 8 }).reference;
		expect(a).not.toBe(b);
		const c = paymentReferenceFor('iban', invoice).reference;
		const d = paymentReferenceFor('iban', { ...invoice, sequenceValue: 8 }).reference;
		expect(c).not.toBe(d);
	});
});
