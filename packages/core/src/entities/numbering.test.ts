import { describe, expect, it } from 'vitest';
import { unwrap } from '../shared/result';
import {
	DEFAULT_NUMBER_PREFIXES,
	NUMBER_PATTERN_DEFAULT,
	NumberSequenceSchema,
	allocateNumber,
	formatDocumentNumber,
	isValidNumberPattern,
	parseDocumentNumber,
	type NumberSequence
} from './numbering';

const sequence: NumberSequence = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	documentType: 'invoice',
	prefix: 'INV-',
	pattern: NUMBER_PATTERN_DEFAULT,
	year: null,
	nextValue: 1
} as NumberSequence;

describe('formatDocumentNumber()', () => {
	it('matches the numbers the old app produced', () => {
		expect(
			formatDocumentNumber(NUMBER_PATTERN_DEFAULT, { prefix: 'OFF-', year: 2026, value: 1 })
		).toBe('OFF-2026-001');
		expect(
			formatDocumentNumber(NUMBER_PATTERN_DEFAULT, { prefix: 'INV-', year: 2026, value: 1234 })
		).toBe('INV-2026-1234');
	});

	it('supports patterns without a year and other widths', () => {
		expect(formatDocumentNumber('{prefix}{n:5}', { prefix: 'R', year: 2026, value: 42 })).toBe(
			'R00042'
		);
		expect(formatDocumentNumber('{n}/{year}', { prefix: '', year: 2026, value: 7 })).toBe('7/2026');
	});

	it('rejects patterns without exactly one counter', () => {
		expect(isValidNumberPattern('{prefix}{year}')).toBe(false);
		expect(isValidNumberPattern('{n}{n:3}')).toBe(false);
		expect(isValidNumberPattern('{prefix}{n:3}{oops}')).toBe(false);
		expect(isValidNumberPattern('{prefix}{n:10}')).toBe(false);
		expect(() => formatDocumentNumber('{prefix}', { prefix: 'X', year: 2026, value: 1 })).toThrow();
	});
});

describe('NumberSequenceSchema', () => {
	it('refuses a yearly sequence whose pattern has no {year}', () => {
		const result = NumberSequenceSchema.safeParse({
			...sequence,
			year: 2026,
			pattern: '{prefix}{n:3}'
		});
		expect(result.success).toBe(false);
		if (!result.success) expect(result.error.issues[0]?.path).toEqual(['pattern']);
		expect(
			NumberSequenceSchema.safeParse({ ...sequence, year: null, pattern: '{prefix}{n:3}' }).success
		).toBe(true);
	});
});

describe('parseDocumentNumber()', () => {
	it('reads year and counter back', () => {
		expect(parseDocumentNumber(NUMBER_PATTERN_DEFAULT, 'OFF-', 'OFF-2025-017')).toEqual({
			year: 2025,
			value: 17
		});
		expect(parseDocumentNumber('{prefix}{n:5}', 'R', 'R00042')).toEqual({ year: null, value: 42 });
	});

	it('returns null for foreign numbers', () => {
		expect(parseDocumentNumber(NUMBER_PATTERN_DEFAULT, 'OFF-', 'INV-2025-017')).toBeNull();
		expect(parseDocumentNumber(NUMBER_PATTERN_DEFAULT, 'OFF-', 'OFF-2025-01a')).toBeNull();
	});
});

describe('allocateNumber()', () => {
	it('issues the next value and advances the sequence', () => {
		const first = unwrap(allocateNumber(sequence, 2026));
		expect(first.number).toBe('INV-2026-001');
		expect(first.value).toBe(1);
		expect(first.sequence.nextValue).toBe(2);
		expect(unwrap(allocateNumber(first.sequence, 2026)).number).toBe('INV-2026-002');
	});

	it('keeps counting across years when year is null', () => {
		const next = unwrap(allocateNumber({ ...sequence, nextValue: 57 }, 2027));
		expect(next.number).toBe('INV-2027-057');
		expect(next.sequence.year).toBeNull();
	});

	it('restarts at 1 when the sequence is per year and the year moves forward', () => {
		const yearly = { ...sequence, year: 2026, nextValue: 57 };
		expect(unwrap(allocateNumber(yearly, 2026)).number).toBe('INV-2026-057');
		const rolled = unwrap(allocateNumber(yearly, 2027));
		expect(rolled.number).toBe('INV-2027-001');
		expect(rolled.sequence).toMatchObject({ year: 2027, nextValue: 2 });
	});

	it('never rewinds a yearly sequence for a backdated document', () => {
		const yearly = { ...sequence, year: 2027, nextValue: 5 };
		const result = allocateNumber(yearly, 2026);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('precondition_failed');
	});

	it('refuses a yearly sequence without {year} in the pattern', () => {
		const broken = { ...sequence, year: 2025, nextValue: 50, pattern: '{prefix}{n:3}' };
		expect(allocateNumber(broken, 2026).ok).toBe(false);
	});

	it('has a default prefix for every document type', () => {
		expect(DEFAULT_NUMBER_PREFIXES).toEqual({
			offer: 'OFF-',
			invoice: 'INV-',
			delivery_note: 'DN-',
			credit_note: 'CN-'
		});
	});
});
