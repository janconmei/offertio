import { z } from 'zod';
import {
	divideRoundHalfAwayFromZero,
	percentOf,
	rappen,
	roundToFiveRappen,
	subtractRappen,
	sumRappen,
	toHundredths,
	type Rappen
} from '../shared/money';
import { RappenSchema } from '../shared/schemas';
import { VatRateSchema, type VatRate } from '../swiss/vat';

/**
 * Document arithmetic (Invarianten 4 und 5):
 * - every line is rounded to a Rappen once: quantity × unit price × (1 − line discount)
 * - the document discount is spread proportionally over every VAT rate
 * - VAT is computed per rate on the discounted base
 * - with roundTotalTo5 the grand total lands on 0.05 and the difference is shown
 */
export interface CalculationLine {
	quantity: number;
	/** Null only on delivery notes, which carry no prices. */
	unitPrice: Rappen | null;
	discountPct: number | null;
	vatRate: VatRate;
}

export interface CalculationOptions {
	discountPct: number | null;
	vatEnabled: boolean;
	roundTotalTo5: boolean;
}

/** One row per VAT rate: net base after the document discount and the VAT on it. */
export const VatBreakdownEntrySchema = z.object({
	rate: VatRateSchema,
	base: RappenSchema,
	amount: RappenSchema
});
export type VatBreakdownEntry = z.infer<typeof VatBreakdownEntrySchema>;

export interface DocumentTotals {
	lineTotals: Rappen[];
	subtotal: Rappen;
	discountAmount: Rappen;
	vatBreakdown: VatBreakdownEntry[];
	vatTotal: Rappen;
	roundingAmount: Rappen;
	total: Rappen;
}

/** quantity × unitPrice × (1 − discount), rounded once, half away from zero. */
export function lineTotal(line: CalculationLine): Rappen {
	if (line.unitPrice === null) return rappen(0);
	const quantity = BigInt(toHundredths(line.quantity));
	const discountBp = BigInt(toHundredths(line.discountPct ?? 0));
	const numerator = BigInt(line.unitPrice) * quantity * (10000n - discountBp);
	return rappen(Number(divideRoundHalfAwayFromZero(numerator, 100n * 10000n)));
}

export function calculateTotals(
	lines: readonly CalculationLine[],
	options: CalculationOptions
): DocumentTotals {
	const lineTotals = lines.map(lineTotal);
	const subtotal = sumRappen(lineTotals);

	// Group net amounts by rate. Without VAT everything is one 0% bucket.
	const byRate = new Map<VatRate, Rappen>();
	lines.forEach((line, i) => {
		const rate: VatRate = options.vatEnabled ? line.vatRate : 0;
		byRate.set(rate, rappen((byRate.get(rate) ?? 0) + (lineTotals[i] ?? 0)));
	});

	const discountPct = options.discountPct ?? 0;
	let discountAmount = rappen(0);
	let vatTotal = rappen(0);
	const vatBreakdown: VatBreakdownEntry[] = [];

	for (const [rate, grossBase] of [...byRate.entries()].sort((a, b) => b[0] - a[0])) {
		const discount = percentOf(grossBase, discountPct);
		const base = subtractRappen(grossBase, discount);
		const amount = percentOf(base, rate);
		discountAmount = rappen(discountAmount + discount);
		vatTotal = rappen(vatTotal + amount);
		if (options.vatEnabled) vatBreakdown.push({ rate, base, amount });
	}

	const beforeRounding = rappen(subtotal - discountAmount + vatTotal);
	const total = options.roundTotalTo5 ? roundToFiveRappen(beforeRounding) : beforeRounding;
	const roundingAmount = subtractRappen(total, beforeRounding);

	return { lineTotals, subtotal, discountAmount, vatBreakdown, vatTotal, roundingAmount, total };
}

export interface StoredTotals {
	subtotal: Rappen;
	discountAmount: Rappen;
	vatTotal: Rappen;
	roundingAmount: Rappen;
	total: Rappen;
	vatBreakdown: readonly VatBreakdownEntry[];
	/** Stored line_total per line, in position order. */
	lineTotals: readonly Rappen[];
}

/**
 * Invariante 4: stored totals and line totals must equal a fresh calculation from
 * the lines. The breakdown is compared per rate, so storage order does not matter.
 */
export function totalsMatch(stored: StoredTotals, computed: DocumentTotals): boolean {
	if (
		stored.subtotal !== computed.subtotal ||
		stored.discountAmount !== computed.discountAmount ||
		stored.vatTotal !== computed.vatTotal ||
		stored.roundingAmount !== computed.roundingAmount ||
		stored.total !== computed.total ||
		stored.lineTotals.length !== computed.lineTotals.length ||
		stored.vatBreakdown.length !== computed.vatBreakdown.length
	) {
		return false;
	}
	if (stored.lineTotals.some((value, i) => value !== computed.lineTotals[i])) return false;
	const byRate = new Map(computed.vatBreakdown.map((e) => [e.rate, e]));
	return stored.vatBreakdown.every((entry) => {
		const other = byRate.get(entry.rate);
		return other !== undefined && entry.base === other.base && entry.amount === other.amount;
	});
}
