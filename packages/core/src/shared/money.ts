import type { Brand } from './brand';

/**
 * Money is an integer amount in Rappen (1/100 CHF). Never a float, never { amount, currency }.
 * All arithmetic that could produce fractions goes through BigInt and rounds
 * half away from zero (kaufmännische Rundung).
 */
export type Rappen = number & Brand<'Rappen'>;

export const CURRENCY = 'CHF' as const;
export type Currency = typeof CURRENCY;

/** Swiss number formatting uses the right single quotation mark as thousands separator. */
const THOUSANDS_SEPARATOR = '’';

export function rappen(value: number): Rappen {
	if (!Number.isSafeInteger(value)) {
		throw new TypeError(`Rappen must be a safe integer, got ${String(value)}`);
	}
	return value as Rappen;
}

export function isRappen(value: unknown): value is Rappen {
	return typeof value === 'number' && Number.isSafeInteger(value);
}

/**
 * Converts a decimal with at most two places (quantities, percentages) to an integer
 * in hundredths. Tolerates binary float noise like 3.3000000000000003.
 */
export function toHundredths(value: number): number {
	return toScaledInteger(value, 2);
}

/** True when `value` has at most `decimals` decimal places, tolerating binary float noise. */
export function hasAtMostDecimals(value: number, decimals: number): boolean {
	if (!Number.isFinite(value)) return false;
	const scaled = value * 10 ** decimals;
	return Math.abs(scaled - Math.round(scaled)) <= 1e-6;
}

export function toScaledInteger(value: number, decimals: number): number {
	if (!Number.isFinite(value)) {
		throw new TypeError(`Expected a finite number, got ${String(value)}`);
	}
	const factor = 10 ** decimals;
	const scaled = value * factor;
	const rounded = Math.round(scaled);
	if (!hasAtMostDecimals(value, decimals)) {
		throw new RangeError(
			`Expected at most ${decimals === 2 ? 'two decimals' : `${decimals} decimals`}, got ${value}`
		);
	}
	return rounded;
}

export function addRappen(a: Rappen, b: Rappen): Rappen {
	return rappen(a + b);
}

export function subtractRappen(a: Rappen, b: Rappen): Rappen {
	return rappen(a - b);
}

export function sumRappen(amounts: Iterable<Rappen>): Rappen {
	let total = 0;
	for (const amount of amounts) total += amount;
	return rappen(total);
}

/**
 * amount × factor, where factor is a decimal with at most `factorDecimals` places.
 * Exact integer arithmetic; result rounded half away from zero.
 */
export function scaleRappen(amount: Rappen, factor: number, factorDecimals = 2): Rappen {
	const scaledFactor = BigInt(toScaledInteger(factor, factorDecimals));
	const denominator = 10n ** BigInt(factorDecimals);
	return rappen(Number(divideRoundHalfAwayFromZero(BigInt(amount) * scaledFactor, denominator)));
}

/** percent is a decimal percentage like 8.1 or 12.5 (max two decimals). */
export function percentOf(amount: Rappen, percent: number): Rappen {
	const basisPoints = BigInt(toHundredths(percent));
	return rappen(Number(divideRoundHalfAwayFromZero(BigInt(amount) * basisPoints, 10000n)));
}

/** Rounds to the nearest 0.05 CHF. Ties cannot occur on integers, so "half up" is exact. */
export function roundToFiveRappen(amount: Rappen): Rappen {
	const sign = amount < 0 ? -1 : 1;
	const magnitude = Math.abs(amount);
	return rappen(sign * Math.floor((magnitude + 2) / 5) * 5);
}

export function divideRoundHalfAwayFromZero(numerator: bigint, denominator: bigint): bigint {
	if (denominator <= 0n) throw new RangeError('denominator must be positive');
	const negative = numerator < 0n;
	const magnitude = negative ? -numerator : numerator;
	const quotient = (magnitude * 2n + denominator) / (2n * denominator);
	return negative ? -quotient : quotient;
}

const CHF_TEXT = /^(\d{1,3}(?:['’]\d{3})+|\d+)(?:[.,](\d{1,2}))?$/;

/**
 * Reads a franc amount written as text into Rappen, on the digits alone, so no binary
 * float is involved. Null for negatives, more than two decimals, or a comma that could
 * be a thousands separator ("1,234").
 */
export function parseRappen(text: string): Rappen | null {
	const match = CHF_TEXT.exec(text.trim());
	if (!match) return null;
	const francs = (match[1] ?? '').replace(/['’]/g, '');
	const value = Number(`${francs}${(match[2] ?? '').padEnd(2, '0')}`);
	return Number.isSafeInteger(value) ? (value as Rappen) : null;
}

/** "1’234.56" */
export function formatRappen(amount: Rappen): string {
	const negative = amount < 0;
	const magnitude = Math.abs(amount);
	const francs = Math.floor(magnitude / 100);
	const cents = magnitude % 100;
	const grouped = francs.toString().replace(/\B(?=(\d{3})+(?!\d))/g, THOUSANDS_SEPARATOR);
	return `${negative ? '-' : ''}${grouped}.${cents.toString().padStart(2, '0')}`;
}

/** "CHF 1’234.56" */
/** "CHF 1’234.56", negatives as "-CHF 0.01" so the sign reads before the currency. */
export function formatChf(amount: Rappen): string {
	const text = formatRappen(amount);
	return text.startsWith('-') ? `-${CURRENCY} ${text.slice(1)}` : `${CURRENCY} ${text}`;
}
