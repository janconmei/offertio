import { describe, expect, it } from 'vitest';
import { draftPayload, validPaymentTerms, type DraftFields } from './draft-payload';

const line = (overrides: Partial<DraftFields['lines'][number]> = {}) => ({
	id: 'line-1',
	name: 'Beratung',
	description: '',
	quantity: '2',
	unit: 'hour',
	unitPrice: '120.50',
	discountPct: '',
	vatRate: '8.1',
	catalogItemId: null,
	projectId: null,
	...overrides
});

const fields = (overrides: Partial<DraftFields> = {}): DraftFields => ({
	type: 'invoice',
	issueDate: '2026-11-09',
	validUntil: '',
	paymentTermsDays: '30',
	deliveryDate: '',
	intro: '',
	notes: '',
	terms: '',
	discountPct: '',
	discountName: '',
	lines: [line()],
	...overrides
});

const priced = { priced: true, withVat: true };

describe('draftPayload', () => {
	it('sends money in Rappen and keeps the id of an existing line', () => {
		const [sent] = draftPayload(fields(), priced).lines;
		expect(sent).toMatchObject({ id: 'line-1', unitPrice: 12050, quantity: 2, vatRate: 8.1 });
	});

	it('omits the id of a line that was never saved', () => {
		const [sent] = draftPayload(fields({ lines: [line({ id: null })] }), priced).lines;
		expect(sent).not.toHaveProperty('id');
	});

	it('leaves prices and discounts off a delivery note', () => {
		const payload = draftPayload(fields({ type: 'delivery_note', deliveryDate: '2026-11-10' }), {
			priced: false,
			withVat: true
		});
		expect(payload.lines[0]).not.toHaveProperty('unitPrice');
		expect(payload).not.toHaveProperty('discountPct');
		expect(payload).toHaveProperty('deliveryDate', '2026-11-10');
	});

	it('leaves the VAT rate off without VAT', () => {
		const [sent] = draftPayload(fields(), { priced: true, withVat: false }).lines;
		expect(sent).not.toHaveProperty('vatRate');
	});

	it('keeps the stored payment term when the field is invalid', () => {
		expect(draftPayload(fields({ paymentTermsDays: '' }), priced)).not.toHaveProperty(
			'paymentTermsDays'
		);
		expect(draftPayload(fields({ paymentTermsDays: '14' }), priced).paymentTermsDays).toBe(14);
	});

	it('sends only the date field of its own type', () => {
		const offer = draftPayload(
			fields({ type: 'offer', validUntil: '2026-12-09', deliveryDate: '2026-12-01' }),
			priced
		);
		expect(offer.validUntil).toBe('2026-12-09');
		expect(offer).not.toHaveProperty('deliveryDate');
		expect(offer).not.toHaveProperty('paymentTermsDays');
	});

	it('turns empty texts into null and reads a Swiss decimal comma', () => {
		const payload = draftPayload(fields({ intro: '  ', discountPct: '2,5' }), priced);
		expect(payload.intro).toBeNull();
		expect(payload.discountPct).toBe(2.5);
	});

	it('flattens line breaks out of a line name', () => {
		const [sent] = draftPayload(fields({ lines: [line({ name: 'A\n B' })] }), priced).lines;
		expect(sent?.name).toBe('A B');
	});
});

describe('validPaymentTerms', () => {
	it('accepts whole days from 0 to 365', () => {
		expect(validPaymentTerms('0')).toBe(true);
		expect(validPaymentTerms(' 365 ')).toBe(true);
	});

	it('refuses anything else', () => {
		expect(validPaymentTerms('')).toBe(false);
		expect(validPaymentTerms('366')).toBe(false);
		expect(validPaymentTerms('1.5')).toBe(false);
		expect(validPaymentTerms('-1')).toBe(false);
	});
});
