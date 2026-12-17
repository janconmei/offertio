import { describe, expect, it } from 'vitest';
import {
	CountrySchema,
	IsoDateSchema,
	IsoDateTimeSchema,
	PercentSchema,
	QuantitySchema,
	RappenSchema,
	SwissVatNumberSchema,
	TimeOfDaySchema,
	UuidSchema
} from './schemas';

describe('RappenSchema', () => {
	it('accepts integers and rejects floats', () => {
		expect(RappenSchema.parse(1500)).toBe(1500);
		expect(RappenSchema.parse(-20)).toBe(-20);
		expect(RappenSchema.safeParse(15.5).success).toBe(false);
		expect(RappenSchema.safeParse('1500').success).toBe(false);
	});
});

describe('PercentSchema', () => {
	it('accepts up to two decimals between 0 and 100', () => {
		expect(PercentSchema.parse(8.1)).toBe(8.1);
		expect(PercentSchema.parse(12.55)).toBe(12.55);
		expect(PercentSchema.parse(0)).toBe(0);
		expect(PercentSchema.parse(100)).toBe(100);
		expect(PercentSchema.safeParse(100.01).success).toBe(false);
		expect(PercentSchema.safeParse(-1).success).toBe(false);
		expect(PercentSchema.safeParse(1.005).success).toBe(false);
	});
});

describe('QuantitySchema', () => {
	it('matches numeric(10,2)', () => {
		expect(QuantitySchema.parse(1.25)).toBe(1.25);
		expect(QuantitySchema.parse(-1)).toBe(-1);
		expect(QuantitySchema.safeParse(1.255).success).toBe(false);
		expect(QuantitySchema.safeParse(100_000_000).success).toBe(false);
	});
});

describe('date and id schemas', () => {
	it('validates calendar dates, timestamps and uuids', () => {
		expect(IsoDateSchema.parse('2026-02-07')).toBe('2026-02-07');
		expect(IsoDateSchema.safeParse('2026-02-30').success).toBe(false);
		expect(IsoDateTimeSchema.parse('2026-02-07T10:00:00Z')).toBe('2026-02-07T10:00:00Z');
		expect(IsoDateTimeSchema.parse('2026-02-07T10:00:00+01:00')).toBe('2026-02-07T10:00:00+01:00');
		expect(IsoDateTimeSchema.safeParse('2026-02-07').success).toBe(false);
		expect(UuidSchema.safeParse('018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f').success).toBe(true);
		expect(UuidSchema.safeParse('abc').success).toBe(false);
	});
});

describe('Swiss formats', () => {
	it('validates UID/VAT numbers', () => {
		expect(SwissVatNumberSchema.parse('CHE-123.456.789 MWST')).toBe('CHE-123.456.789 MWST');
		expect(SwissVatNumberSchema.parse('CHE-123.456.789')).toBe('CHE-123.456.789');
		expect(SwissVatNumberSchema.safeParse('CHE123456789').success).toBe(false);
		expect(SwissVatNumberSchema.safeParse('DE123456789').success).toBe(false);
	});

	it('validates country codes and times', () => {
		expect(CountrySchema.parse('CH')).toBe('CH');
		expect(CountrySchema.safeParse('ch').success).toBe(false);
		expect(TimeOfDaySchema.parse('09:30')).toBe('09:30');
		expect(TimeOfDaySchema.safeParse('24:00').success).toBe(false);
	});
});
