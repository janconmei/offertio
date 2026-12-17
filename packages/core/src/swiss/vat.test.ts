import { describe, expect, it } from 'vitest';
import {
	CurrentVatRateSchema,
	LEGACY_VAT_RATES,
	STANDARD_VAT_RATE,
	VAT_RATES,
	VatRateSchema,
	isCurrentVatRate,
	isVatRate
} from './vat';

describe('VAT rates', () => {
	it('offers exactly the four current Swiss rates for new input', () => {
		expect(VAT_RATES).toEqual([8.1, 3.8, 2.6, 0]);
		expect(STANDARD_VAT_RATE).toBe(8.1);
		for (const rate of VAT_RATES) expect(CurrentVatRateSchema.parse(rate)).toBe(rate);
		expect(CurrentVatRateSchema.safeParse(7.7).success).toBe(false);
		expect(isCurrentVatRate(2.6)).toBe(true);
		expect(isCurrentVatRate(7.7)).toBe(false);
	});

	it('keeps the pre-2024 rates readable on stored lines', () => {
		expect(LEGACY_VAT_RATES).toEqual([7.7, 3.7, 2.5]);
		for (const rate of LEGACY_VAT_RATES) expect(VatRateSchema.parse(rate)).toBe(rate);
		expect(VatRateSchema.safeParse(19).success).toBe(false);
		expect(isVatRate(3.7)).toBe(true);
		expect(isVatRate(2.4)).toBe(false);
	});
});
