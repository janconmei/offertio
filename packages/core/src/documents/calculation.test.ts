import { describe, expect, it } from 'vitest';
import { rappen } from '../shared/money';
import { calculateTotals, lineTotal, totalsMatch, type CalculationLine } from './calculation';

const line = (
	quantity: number,
	unitPriceRappen: number | null,
	vatRate: CalculationLine['vatRate'] = 8.1,
	discountPct: number | null = null
): CalculationLine => ({
	quantity,
	unitPrice: unitPriceRappen === null ? null : rappen(unitPriceRappen),
	discountPct,
	vatRate
});

const plain = { discountPct: null, vatEnabled: true, roundTotalTo5: true };

describe('lineTotal()', () => {
	it('multiplies quantity and unit price', () => {
		expect(lineTotal(line(2, 15000))).toBe(30000);
		expect(lineTotal(line(1.5, 12000))).toBe(18000);
		expect(lineTotal(line(0.25, 9999))).toBe(2500); // 2499.75 -> 2500
	});

	it('applies the line discount in the same rounding step', () => {
		expect(lineTotal(line(1, 10000, 8.1, 10))).toBe(9000);
		expect(lineTotal(line(3, 3333, 8.1, 33.33))).toBe(6666); // 9999 × 0.6667 = 6666.33
	});

	it('is zero for unpriced lines (delivery notes)', () => {
		expect(lineTotal(line(5, null))).toBe(0);
	});

	it('supports negative quantities for correction lines', () => {
		expect(lineTotal(line(-1, 5000))).toBe(-5000);
	});
});

describe('calculateTotals()', () => {
	it('computes a simple invoice with one rate', () => {
		const totals = calculateTotals([line(2, 15000), line(1, 5000)], plain);
		expect(totals.subtotal).toBe(35000);
		expect(totals.discountAmount).toBe(0);
		expect(totals.vatBreakdown).toEqual([{ rate: 8.1, base: 35000, amount: 2835 }]);
		expect(totals.vatTotal).toBe(2835);
		// 350.00 + 28.35 = 378.35 -> already on 0.05
		expect(totals.roundingAmount).toBe(0);
		expect(totals.total).toBe(37835);
	});

	it('rounds the grand total to 0.05 and shows the difference', () => {
		// 123.45 net, 8.1% VAT = 10.00 (9.99945) -> 133.45, already on 0.05.
		// Use 100.01 net: VAT 8.10 -> 108.11 -> 108.10, rounding -0.01
		const totals = calculateTotals([line(1, 10001)], plain);
		expect(totals.vatTotal).toBe(810);
		expect(totals.total).toBe(10810);
		expect(totals.roundingAmount).toBe(-1);
	});

	it('keeps the exact amount when rounding is off', () => {
		const totals = calculateTotals([line(1, 10001)], { ...plain, roundTotalTo5: false });
		expect(totals.total).toBe(10811);
		expect(totals.roundingAmount).toBe(0);
	});

	it('spreads the document discount over each VAT rate', () => {
		const totals = calculateTotals([line(1, 10000, 8.1), line(1, 10000, 2.6), line(1, 1000, 0)], {
			...plain,
			discountPct: 10
		});
		expect(totals.subtotal).toBe(21000);
		expect(totals.discountAmount).toBe(2100);
		expect(totals.vatBreakdown).toEqual([
			{ rate: 8.1, base: 9000, amount: 729 },
			{ rate: 2.6, base: 9000, amount: 234 },
			{ rate: 0, base: 900, amount: 0 }
		]);
		expect(totals.vatTotal).toBe(963);
		// 21000 - 2100 + 963 = 19863 -> 19865
		expect(totals.total).toBe(19865);
		expect(totals.roundingAmount).toBe(2);
	});

	it('sorts the breakdown by rate, highest first, regardless of line order', () => {
		const totals = calculateTotals(
			[line(1, 100, 0), line(1, 100, 2.6), line(1, 100, 8.1), line(1, 100, 3.8)],
			plain
		);
		expect(totals.vatBreakdown.map((e) => e.rate)).toEqual([8.1, 3.8, 2.6, 0]);
	});

	it('ignores line VAT rates and reports no breakdown when VAT is disabled', () => {
		const totals = calculateTotals([line(1, 10000, 8.1), line(1, 5000, 2.6)], {
			discountPct: 5,
			vatEnabled: false,
			roundTotalTo5: true
		});
		expect(totals.vatBreakdown).toEqual([]);
		expect(totals.vatTotal).toBe(0);
		expect(totals.discountAmount).toBe(750);
		expect(totals.total).toBe(14250);
	});

	it('handles an empty document', () => {
		const totals = calculateTotals([], plain);
		expect(totals).toEqual({
			lineTotals: [],
			subtotal: 0,
			discountAmount: 0,
			vatBreakdown: [],
			vatTotal: 0,
			roundingAmount: 0,
			total: 0
		});
	});

	it('never produces fractions of a Rappen anywhere', () => {
		const totals = calculateTotals(
			[line(1.33, 9999, 8.1, 7.5), line(2.67, 333, 2.6), line(0.1, 1, 3.8)],
			{ ...plain, discountPct: 3.33 }
		);
		const values = [
			...totals.lineTotals,
			totals.subtotal,
			totals.discountAmount,
			totals.vatTotal,
			totals.roundingAmount,
			totals.total,
			...totals.vatBreakdown.flatMap((e) => [e.base, e.amount])
		];
		for (const v of values) expect(Number.isSafeInteger(v)).toBe(true);
		expect(totals.total % 5).toBe(0);
	});
});

describe('totalsMatch()', () => {
	const computed = calculateTotals([line(1, 10000, 8.1), line(1, 1000, 2.6)], plain);
	const stored = {
		subtotal: computed.subtotal,
		discountAmount: computed.discountAmount,
		vatTotal: computed.vatTotal,
		roundingAmount: computed.roundingAmount,
		total: computed.total,
		vatBreakdown: computed.vatBreakdown.map((e) => ({ ...e })),
		lineTotals: [...computed.lineTotals]
	};

	it('accepts a faithful copy, in any breakdown order', () => {
		expect(totalsMatch(stored, computed)).toBe(true);
		expect(
			totalsMatch({ ...stored, vatBreakdown: [...stored.vatBreakdown].reverse() }, computed)
		).toBe(true);
	});

	it('rejects drift in totals, breakdown or a single line', () => {
		expect(totalsMatch({ ...stored, total: rappen(stored.total + 5) }, computed)).toBe(false);
		expect(totalsMatch({ ...stored, vatBreakdown: [stored.vatBreakdown[0]!] }, computed)).toBe(
			false
		);
		expect(
			totalsMatch(
				{ ...stored, lineTotals: [rappen(stored.lineTotals[0]! + 1), stored.lineTotals[1]!] },
				computed
			)
		).toBe(false);
	});
});

describe('documented rounding behaviour', () => {
	it('per-rate discount may differ from the naive discount by one Rappen', () => {
		const totals = calculateTotals([line(1, 1, 8.1), line(1, 67, 2.6)], {
			...plain,
			discountPct: 12.5,
			roundTotalTo5: false
		});
		// naive: 12.5% of 68 = 8.5 -> 9; per rate: 0 + 8 = 8
		expect(totals.discountAmount).toBe(8);
		expect(totals.total).toBe(68 - 8 + totals.vatTotal);
	});

	it('handles negative correction lines symmetrically', () => {
		const totals = calculateTotals([line(1, -10001)], plain);
		expect(totals.vatTotal).toBe(-810);
		expect(totals.total).toBe(-10810);
		expect(totals.roundingAmount).toBe(1);
	});

	it('zeroes everything at a 100% document discount', () => {
		const totals = calculateTotals([line(1, 10000, 8.1), line(1, 1000, 2.6)], {
			...plain,
			discountPct: 100
		});
		expect(totals.discountAmount).toBe(11000);
		expect(totals.vatBreakdown.map((e) => e.base)).toEqual([0, 0]);
		expect(totals.total).toBe(0);
	});

	it('combines line and document discounts', () => {
		const totals = calculateTotals([line(2, 10000, 8.1, 10)], {
			...plain,
			discountPct: 10,
			roundTotalTo5: false
		});
		expect(totals.lineTotals).toEqual([18000]);
		expect(totals.discountAmount).toBe(1800);
		expect(totals.vatBreakdown).toEqual([{ rate: 8.1, base: 16200, amount: 1312 }]);
		expect(totals.total).toBe(17512);
	});
});
