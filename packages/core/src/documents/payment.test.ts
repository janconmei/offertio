import { describe, expect, it } from 'vitest';
import { rappen } from '../shared/money';
import { PaymentSchema, outstandingAmount, paidPercentage, paidTotal } from './payment';

const payment = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	documentId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e01',
	amount: 5000,
	paidOn: '2026-01-15',
	method: 'bank',
	reference: null,
	note: null,
	receiptFileId: null,
	createdBy: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e02',
	deletedAt: null
};

describe('PaymentSchema', () => {
	it('accepts positive integer amounts with a known method', () => {
		expect(PaymentSchema.safeParse(payment).success).toBe(true);
		expect(PaymentSchema.safeParse({ ...payment, method: null }).success).toBe(true);
	});

	it('rejects zero, negative, fractional amounts and unknown methods', () => {
		expect(PaymentSchema.safeParse({ ...payment, amount: 0 }).success).toBe(false);
		expect(PaymentSchema.safeParse({ ...payment, amount: -1 }).success).toBe(false);
		expect(PaymentSchema.safeParse({ ...payment, amount: 10.5 }).success).toBe(false);
		expect(PaymentSchema.safeParse({ ...payment, method: 'card' }).success).toBe(false);
	});
});

describe('payment arithmetic', () => {
	it('sums live payments and ignores deleted ones', () => {
		const paid = paidTotal([
			{ amount: rappen(3000), deletedAt: null },
			{ amount: rappen(2000), deletedAt: null },
			{ amount: rappen(9999), deletedAt: '2026-01-02T00:00:00Z' as never }
		]);
		expect(paid).toBe(5000);
		expect(outstandingAmount(rappen(12000), paid)).toBe(7000);
		expect(outstandingAmount(rappen(4000), paid)).toBe(-1000);
	});

	it('reports a capped percentage', () => {
		expect(paidPercentage(rappen(10000), rappen(2500))).toBe(25);
		expect(paidPercentage(rappen(10000), rappen(12000))).toBe(100);
		expect(paidPercentage(rappen(0), rappen(0))).toBe(100);
		expect(paidPercentage(rappen(3), rappen(1))).toBe(33);
		expect(paidPercentage(rappen(200), rappen(199))).toBe(99);
	});
});
