import { z } from 'zod';

/** Swiss VAT rates valid since 1 January 2024. 0 for exempt lines and non-liable organisations. */
export const VAT_RATES = [8.1, 3.8, 2.6, 0] as const;
export type CurrentVatRate = (typeof VAT_RATES)[number];

/** Rates valid until 31 December 2023; they survive only on frozen, migrated documents. */
export const LEGACY_VAT_RATES = [7.7, 3.7, 2.5] as const;
export type LegacyVatRate = (typeof LEGACY_VAT_RATES)[number];

export type VatRate = CurrentVatRate | LegacyVatRate;

/** What a user may pick today (catalog items, new lines). */
export const CurrentVatRateSchema = z.union([
	z.literal(8.1),
	z.literal(3.8),
	z.literal(2.6),
	z.literal(0)
]);

/** What a stored line may carry, including pre-2024 rates on migrated documents. */
export const VatRateSchema = z.union([
	CurrentVatRateSchema,
	z.literal(7.7),
	z.literal(3.7),
	z.literal(2.5)
]);

export const STANDARD_VAT_RATE: CurrentVatRate = 8.1;

export function isVatRate(value: unknown): value is VatRate {
	return (
		(VAT_RATES as readonly number[]).includes(value as number) ||
		(LEGACY_VAT_RATES as readonly number[]).includes(value as number)
	);
}

export function isCurrentVatRate(value: unknown): value is CurrentVatRate {
	return (VAT_RATES as readonly number[]).includes(value as number);
}
