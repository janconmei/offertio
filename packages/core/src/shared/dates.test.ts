import { describe, expect, it } from 'vitest';
import {
	addDays,
	compareIsoDate,
	daysBetween,
	isIsoDate,
	isoDate,
	isoDateFromParts,
	isoDateInZurich,
	isoDateParts,
	isoDateTime,
	zurichInstant,
	zurichWallClock
} from './dates';

describe('Zurich wall clock', () => {
	it('reads an instant as date and time in Zurich, winter and summer', () => {
		expect(zurichWallClock(new Date('2026-01-15T08:30:00Z'))).toEqual({
			date: '2026-01-15',
			time: '09:30'
		});
		expect(zurichWallClock(new Date('2026-07-15T08:30:45Z'))).toEqual({
			date: '2026-07-15',
			time: '10:30'
		});
		expect(zurichWallClock(new Date('2026-07-15T22:30:00Z'))).toEqual({
			date: '2026-07-16',
			time: '00:30'
		});
	});

	it('turns a Zurich date and time back into the instant', () => {
		expect(zurichInstant(isoDate('2026-01-15'), '09:30').toISOString()).toBe(
			'2026-01-15T08:30:00.000Z'
		);
		expect(zurichInstant(isoDate('2026-07-15'), '10:30').toISOString()).toBe(
			'2026-07-15T08:30:00.000Z'
		);
	});
});

describe('isoDate()', () => {
	it('accepts real calendar dates', () => {
		expect(isoDate('2026-02-07')).toBe('2026-02-07');
		expect(isoDate('2024-02-29')).toBe('2024-02-29');
	});

	it('rejects malformed or impossible dates', () => {
		expect(() => isoDate('2026-2-7')).toThrow();
		expect(() => isoDate('2026-13-01')).toThrow();
		expect(() => isoDate('2025-02-29')).toThrow();
		expect(() => isoDate('07.02.2026')).toThrow();
		expect(isIsoDate('2026-04-31')).toBe(false);
	});
});

describe('calendar arithmetic', () => {
	it('adds days across month and year boundaries', () => {
		expect(addDays(isoDate('2026-01-31'), 1)).toBe('2026-02-01');
		expect(addDays(isoDate('2026-12-02'), 30)).toBe('2027-01-01');
		expect(addDays(isoDate('2026-03-01'), -1)).toBe('2026-02-28');
	});

	it('compares and measures distance', () => {
		expect(compareIsoDate(isoDate('2026-01-01'), isoDate('2026-01-02'))).toBeLessThan(0);
		expect(compareIsoDate(isoDate('2026-01-02'), isoDate('2026-01-02'))).toBe(0);
		expect(daysBetween(isoDate('2026-01-01'), isoDate('2026-01-31'))).toBe(30);
		expect(daysBetween(isoDate('2026-01-31'), isoDate('2026-01-01'))).toBe(-30);
	});

	it('round-trips parts', () => {
		expect(isoDateParts(isoDate('2026-02-07'))).toEqual({ year: 2026, month: 2, day: 7 });
		expect(isoDateFromParts(2026, 2, 7)).toBe('2026-02-07');
	});
});

describe('isoDateTime()', () => {
	it('requires time and offset like the schema', () => {
		expect(isoDateTime('2026-02-07T10:00:00Z')).toBe('2026-02-07T10:00:00Z');
		expect(isoDateTime('2026-02-07T10:00:00.123+01:00')).toBe('2026-02-07T10:00:00.123+01:00');
		expect(() => isoDateTime('2026-02-07')).toThrow();
		expect(() => isoDateTime('2026-02-07T10:00:00')).toThrow();
	});
});

describe('isoDateInZurich()', () => {
	it('uses the Swiss calendar day, not UTC', () => {
		// 23:30 UTC on 31 Dec is already 00:30 on 1 Jan in Zurich (CET).
		expect(isoDateInZurich(new Date('2025-12-31T23:30:00Z'))).toBe('2026-01-01');
		// 22:30 UTC in summer (CEST, +2) is 00:30 next day.
		expect(isoDateInZurich(new Date('2026-06-30T22:30:00Z'))).toBe('2026-07-01');
		expect(isoDateInZurich(new Date('2026-06-30T21:30:00Z'))).toBe('2026-06-30');
	});
});
