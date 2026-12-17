import { describe, expect, it } from 'vitest';
import type { ApiDocument } from '$lib/api/types';
import { documentTotalsRows } from './document-totals';

const doc = (overrides: Partial<ApiDocument> = {}): ApiDocument =>
	({
		type: 'invoice',
		subtotal: 100000,
		discountPct: null,
		discountName: null,
		discountAmount: 0,
		vatEnabled: false,
		vatBreakdown: [],
		vatTotal: 0,
		roundingAmount: 0,
		total: 100000,
		...overrides
	}) as ApiDocument;

describe('documentTotalsRows()', () => {
	it('shows only subtotal and total without discount, VAT or rounding', () => {
		expect(documentTotalsRows(doc()).map((r) => [r.label, r.amount])).toEqual([
			['Zwischentotal', 100000],
			['Total', 100000]
		]);
	});

	it('shows no amounts on a delivery note', () => {
		expect(documentTotalsRows(doc({ type: 'delivery_note' }))).toEqual([]);
	});

	it('names the discount and subtracts it', () => {
		const rows = documentTotalsRows(
			doc({ discountPct: 10, discountName: 'Treue', discountAmount: 10000, total: 90000 })
		);
		expect(rows[1]).toMatchObject({ label: 'Treue 10%', amount: -10000, tone: 'discount' });
	});

	it('falls back to "Rabatt" for an unnamed discount', () => {
		const rows = documentTotalsRows(doc({ discountPct: 5, discountAmount: 5000, total: 95000 }));
		expect(rows[1]?.label).toBe('Rabatt 5%');
	});

	it('lists VAT per rate and skips rates without an amount', () => {
		const rows = documentTotalsRows(
			doc({
				vatEnabled: true,
				vatBreakdown: [
					{ rate: 8.1, base: 80000, amount: 6480 },
					{ rate: 2.6, base: 10000, amount: 260 },
					{ rate: 0, base: 10000, amount: 0 }
				],
				vatTotal: 6740,
				total: 106740
			})
		);
		expect(rows.map((r) => r.label)).toEqual([
			'Zwischentotal',
			'MWST 8.1%',
			'MWST 2.6%',
			'Total inkl. MWST'
		]);
	});

	it('shows one VAT row when an older document has no breakdown', () => {
		const rows = documentTotalsRows(doc({ vatEnabled: true, vatTotal: 8100, total: 108100 }));
		expect(rows[1]).toMatchObject({ label: 'MWST', amount: 8100 });
	});

	it('shows no VAT row on a document without VAT', () => {
		const rows = documentTotalsRows(doc({ vatEnabled: false, vatTotal: 0 }));
		expect(rows.some((r) => r.label.startsWith('MWST'))).toBe(false);
	});

	it('adds up to the stored total, rounding included', () => {
		const rows = documentTotalsRows(
			doc({
				subtotal: 10010,
				discountPct: 10,
				discountAmount: 1001,
				vatEnabled: true,
				vatBreakdown: [{ rate: 8.1, base: 9009, amount: 730 }],
				vatTotal: 730,
				roundingAmount: 1,
				total: 9740
			})
		);
		const total = rows.at(-1)!;
		expect(total).toMatchObject({ tone: 'total', amount: 9740 });
		expect(rows.slice(0, -1).reduce((sum, r) => sum + r.amount, 0)).toBe(total.amount);
		expect(rows.find((r) => r.label === 'Rundung')?.amount).toBe(1);
	});
});
