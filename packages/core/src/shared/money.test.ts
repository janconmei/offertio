import { describe, expect, it } from 'vitest';
import {
	addRappen,
	formatChf,
	formatRappen,
	hasAtMostDecimals,
	parseRappen,
	percentOf,
	rappen,
	roundToFiveRappen,
	scaleRappen,
	subtractRappen,
	sumRappen,
	toHundredths
} from './money';

describe('rappen()', () => {
	it('accepts integers, including zero and negatives', () => {
		expect(rappen(0)).toBe(0);
		expect(rappen(12345)).toBe(12345);
		expect(rappen(-500)).toBe(-500);
	});

	it('rejects floats, NaN and unsafe integers', () => {
		expect(() => rappen(1.5)).toThrow(/integer/);
		expect(() => rappen(Number.NaN)).toThrow(/integer/);
		expect(() => rappen(Number.MAX_SAFE_INTEGER + 1)).toThrow(/integer/);
	});
});

describe('toHundredths()', () => {
	it('converts decimals with at most two places to an integer', () => {
		expect(toHundredths(1)).toBe(100);
		expect(toHundredths(8.1)).toBe(810);
		expect(toHundredths(0.05)).toBe(5);
		expect(toHundredths(2.5)).toBe(250);
		expect(toHundredths(1.1 + 2.2)).toBe(330); // 3.3000000000000003 is tolerated
	});

	it('rejects more than two decimal places', () => {
		expect(() => toHundredths(1.005)).toThrow(/two decimals/);
		expect(() => toHundredths(0.001)).toThrow(/two decimals/);
	});
});

describe('hasAtMostDecimals()', () => {
	it('tolerates float noise but not real extra digits', () => {
		expect(hasAtMostDecimals(0.1 + 0.2, 2)).toBe(true);
		expect(hasAtMostDecimals(1.005, 2)).toBe(false);
		expect(hasAtMostDecimals(Number.NaN, 2)).toBe(false);
	});
});

describe('arithmetic', () => {
	it('adds, subtracts and sums', () => {
		expect(addRappen(rappen(100), rappen(250))).toBe(350);
		expect(subtractRappen(rappen(100), rappen(250))).toBe(-150);
		expect(sumRappen([rappen(1), rappen(2), rappen(3)])).toBe(6);
		expect(sumRappen([])).toBe(0);
	});
});

describe('scaleRappen()', () => {
	it('multiplies by a decimal factor and rounds half away from zero', () => {
		expect(scaleRappen(rappen(1000), 2.5)).toBe(2500);
		expect(scaleRappen(rappen(333), 0.5)).toBe(167); // 166.5 -> 167
		expect(scaleRappen(rappen(-333), 0.5)).toBe(-167); // -166.5 -> -167
		expect(scaleRappen(rappen(335), 0.33)).toBe(111); // 110.55 -> 111
		expect(scaleRappen(rappen(100), 0)).toBe(0);
	});

	it('is exact for large amounts (no float drift)', () => {
		// 123'456'789.00 CHF * 99.99
		expect(scaleRappen(rappen(12345678900), 99.99)).toBe(1234444433211);
	});

	it('supports more than two factor decimals when asked', () => {
		expect(scaleRappen(rappen(100000), 1.2345, 4)).toBe(123450);
	});
});

describe('percentOf()', () => {
	it('computes a percentage of an amount in Rappen', () => {
		expect(percentOf(rappen(10000), 8.1)).toBe(810);
		expect(percentOf(rappen(10000), 2.6)).toBe(260);
		expect(percentOf(rappen(10000), 0)).toBe(0);
		expect(percentOf(rappen(1234), 10)).toBe(123); // 123.4 -> 123
		expect(percentOf(rappen(1235), 10)).toBe(124); // 123.5 -> 124
	});
});

describe('roundToFiveRappen()', () => {
	it('rounds to the nearest 5 Rappen, half up', () => {
		expect(roundToFiveRappen(rappen(100))).toBe(100);
		expect(roundToFiveRappen(rappen(101))).toBe(100);
		expect(roundToFiveRappen(rappen(102))).toBe(100);
		expect(roundToFiveRappen(rappen(103))).toBe(105);
		expect(roundToFiveRappen(rappen(104))).toBe(105);
		expect(roundToFiveRappen(rappen(107))).toBe(105);
		expect(roundToFiveRappen(rappen(108))).toBe(110);
	});

	it('rounds negative amounts symmetrically', () => {
		expect(roundToFiveRappen(rappen(-102))).toBe(-100);
		expect(roundToFiveRappen(rappen(-103))).toBe(-105);
		expect(roundToFiveRappen(rappen(-108))).toBe(-110);
		expect(percentOf(rappen(-1235), 10)).toBe(-124);
	});
});

describe('parseRappen', () => {
	it('reads francs as integer Rappen', () => {
		expect(parseRappen('125.50')).toBe(12550);
		expect(parseRappen('299.9')).toBe(29990);
		expect(parseRappen('150')).toBe(15000);
		expect(parseRappen('0')).toBe(0);
		expect(parseRappen('0.05')).toBe(5);
	});

	it('is exact where binary floats are not', () => {
		// 1.15 * 100 and 4.35 * 100 land just below the whole number as floats.
		expect(parseRappen('1.15')).toBe(115);
		expect(parseRappen('4.35')).toBe(435);
		expect(parseRappen('19.99')).toBe(1999);
		expect(parseRappen('1234567.89')).toBe(123456789);
	});

	it('accepts Swiss thousands separators and a decimal comma', () => {
		expect(parseRappen('1’234.50')).toBe(123450);
		expect(parseRappen("1'234'567.05")).toBe(123456705);
		expect(parseRappen('125,5')).toBe(12550);
		expect(parseRappen(' 12.00 ')).toBe(1200);
	});

	it('rejects anything it cannot read exactly', () => {
		for (const value of ['', 'abc', '1.005', '1,234', '1,234.50', '-5', '+5', '1e3', '12.', '.5']) {
			expect(parseRappen(value), value).toBeNull();
		}
		expect(parseRappen('99999999999999999.00')).toBeNull();
	});
});

describe('formatting', () => {
	it('formats Rappen as Swiss francs with apostrophe grouping', () => {
		expect(formatRappen(rappen(0))).toBe('0.00');
		expect(formatRappen(rappen(5))).toBe('0.05');
		expect(formatRappen(rappen(123456))).toBe('1’234.56');
		expect(formatRappen(rappen(100000000))).toBe('1’000’000.00');
		expect(formatRappen(rappen(-123456))).toBe('-1’234.56');
	});

	it('prefixes the currency', () => {
		expect(formatChf(rappen(123450))).toBe('CHF 1’234.50');
		expect(formatChf(rappen(-1))).toBe('-CHF 0.01');
	});
});
