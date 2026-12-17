import { z } from 'zod';
import { isIsoDate, type IsoDate, type IsoDateTime } from './dates';
import { isUuid, type Uuid } from './ids';
import { CURRENCY, hasAtMostDecimals, type Rappen } from './money';

/** Integer amount in Rappen. */
export const RappenSchema = z
	.number()
	.int()
	.transform((n) => n as Rappen);

export const NonNegativeRappenSchema = RappenSchema.refine((n) => n >= 0, {
	message: 'Amount must not be negative'
});

/** Decimal percentage with at most two places, 0 to 100. */
export const PercentSchema = z
	.number()
	.min(0)
	.max(100)
	.refine(
		(n) => Number.isInteger(Math.round(n * 100)) && Math.abs(n * 100 - Math.round(n * 100)) < 1e-6,
		{
			message: 'At most two decimal places'
		}
	);

/** Quantity with at most two decimal places (numeric(10,2)). */
export const QuantitySchema = z
	.number()
	.min(-99_999_999.99)
	.max(99_999_999.99)
	.refine((n) => hasAtMostDecimals(n, 2), { message: 'At most two decimal places' });

export const UuidSchema = z
	.string()
	.refine(isUuid, { message: 'Not a UUID' })
	.transform((s) => s as Uuid);

export const IsoDateSchema = z
	.string()
	.refine(isIsoDate, { message: 'Not a calendar date (YYYY-MM-DD)' })
	.transform((s) => s as IsoDate);

export const IsoDateTimeSchema = z.iso
	.datetime({ offset: true })
	.transform((s) => s as IsoDateTime);

export const CurrencySchema = z.literal(CURRENCY);

export const LANGUAGES = ['de', 'fr', 'it', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LanguageSchema = z.enum(LANGUAGES);

/** ISO 3166-1 alpha-2. */
export const CountrySchema = z
	.string()
	.length(2)
	.regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2 country code');

export const EmailSchema = z.email().max(254);

/** Non-empty, trimmed single-line text. */
export const NameSchema = z.string().trim().min(1).max(200);

export const FreeTextSchema = z.string().max(10_000);

/** Intro, notes, terms and their templates: formatted text is stored as Tiptap JSON, which is longer. */
export const RichTextSchema = z.string().max(50_000);

/** Swiss UID with VAT suffix: CHE-123.456.789 MWST (also TVA / IVA). */
export const SwissVatNumberSchema = z
	.string()
	.trim()
	.regex(/^CHE-\d{3}\.\d{3}\.\d{3}(?: (?:MWST|TVA|IVA))?$/, 'Format: CHE-123.456.789 MWST');

export const PostalCodeSchema = z.string().trim().min(1).max(10);

/** Hex colour like #1a2b3c. */
export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

/** 'HH:MM' 24h time of day. */
export const TimeOfDaySchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Format: HH:MM');
