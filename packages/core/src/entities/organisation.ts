import { z } from 'zod';
import {
	CurrencySchema,
	EmailSchema,
	IsoDateTimeSchema,
	LanguageSchema,
	NameSchema,
	SwissVatNumberSchema,
	UuidSchema
} from '../shared/schemas';
import { IbanKindSchema, ibanKind, isValidIban, normalizeIban } from '../swiss/iban';
import { CurrentVatRateSchema } from '../swiss/vat';
import { AddressSchema, EntityBaseSchema } from './base';

export { IbanKindSchema };
export const VatMethodSchema = z.enum(['effective', 'net_tax_rate']);
export type VatMethod = z.infer<typeof VatMethodSchema>;
export const VatAccountingBasisSchema = z.enum(['agreed', 'received']);
export type VatAccountingBasis = z.infer<typeof VatAccountingBasisSchema>;
export const SenderNameFormatSchema = z.enum(['company', 'company_and_name', 'name']);
export type SenderNameFormat = z.infer<typeof SenderNameFormatSchema>;

/** Saldosteuersatz in percent; the ESTV allows at most two per organisation. */
const NetTaxRatesSchema = z.array(z.number().min(0).max(100)).min(1).max(2);

const OrganisationFieldsSchema = z.object({
	name: NameSchema,
	/** May be empty right after signup; finalizing a document requires a complete address. */
	street: z.string().trim().max(200),
	postalCode: z.string().trim().max(10),
	city: z.string().trim().max(100),
	country: AddressSchema.shape.country,
	/** Empty when the auth provider gave no address; finalizing requires one. */
	email: EmailSchema.or(z.literal('')),
	phone: z.string().trim().max(50).nullable(),
	website: z.string().trim().max(200).nullable(),
	/** Stored normalised: upper case, no spaces. */
	iban: z
		.string()
		.trim()
		.transform((v) => normalizeIban(v))
		.nullable(),
	/** Derived from iban by the core; never set by clients. */
	ibanKind: IbanKindSchema.nullable(),
	logoFileId: UuidSchema.nullable(),
	vatLiable: z.boolean(),
	vatNumber: SwissVatNumberSchema.nullable(),
	vatMethod: VatMethodSchema.nullable(),
	netTaxRates: NetTaxRatesSchema.nullable(),
	vatAccountingBasis: VatAccountingBasisSchema.nullable(),
	defaultVatRate: CurrentVatRateSchema,
	defaultPaymentTermsDays: z.number().int().min(0).max(365),
	roundTotalTo5: z.boolean(),
	language: LanguageSchema,
	currency: CurrencySchema,
	pdfSenderNameFormat: SenderNameFormatSchema,
	pdfQrCreditorFormat: SenderNameFormatSchema,
	/** Set once the setup wizard was finished or skipped; never cleared. */
	onboardingCompletedAt: IsoDateTimeSchema.nullable()
});

/**
 * Cross-field rules: a VAT-liable organisation needs number and method; the net
 * tax rate method needs its rates; an IBAN must be valid and its kind must match.
 * vat_accounting_basis stays optional as in the spec (the old app has no source for it).
 */
function checkOrganisationRules(
	org: z.infer<typeof OrganisationFieldsSchema>,
	ctx: z.RefinementCtx
): void {
	if (org.vatLiable) {
		if (!org.vatNumber) {
			ctx.addIssue({ code: 'custom', path: ['vatNumber'], message: 'Required when VAT liable' });
		}
		if (!org.vatMethod) {
			ctx.addIssue({ code: 'custom', path: ['vatMethod'], message: 'Required when VAT liable' });
		}
	}
	if (org.vatMethod === 'net_tax_rate' && (!org.netTaxRates || org.netTaxRates.length === 0)) {
		ctx.addIssue({
			code: 'custom',
			path: ['netTaxRates'],
			message: 'Required for the net tax rate method'
		});
	}
	if (org.iban !== null) {
		if (!isValidIban(org.iban)) {
			ctx.addIssue({ code: 'custom', path: ['iban'], message: 'Invalid IBAN' });
		} else if (org.ibanKind !== ibanKind(org.iban)) {
			ctx.addIssue({ code: 'custom', path: ['ibanKind'], message: 'Does not match the IBAN' });
		}
	} else if (org.ibanKind !== null) {
		ctx.addIssue({ code: 'custom', path: ['ibanKind'], message: 'Set without an IBAN' });
	}
}

export const OrganisationSchema = EntityBaseSchema.omit({ organisationId: true })
	.extend(OrganisationFieldsSchema.shape)
	.superRefine(checkOrganisationRules);
export type Organisation = z.infer<typeof OrganisationSchema>;

export const ORGANISATION_DEFAULTS = {
	country: 'CH',
	phone: null,
	website: null,
	iban: null,
	ibanKind: null,
	logoFileId: null,
	vatLiable: false,
	vatNumber: null,
	vatMethod: null,
	netTaxRates: null,
	vatAccountingBasis: null,
	defaultVatRate: 8.1,
	defaultPaymentTermsDays: 30,
	roundTotalTo5: true,
	language: 'de',
	currency: 'CHF',
	pdfSenderNameFormat: 'company',
	pdfQrCreditorFormat: 'company',
	onboardingCompletedAt: null
} as const satisfies Partial<Organisation>;

/** Normalises the IBAN and derives its kind; null clears both. */
export function withIban<T extends { iban: string | null; ibanKind: Organisation['ibanKind'] }>(
	org: T,
	iban: string | null
): T {
	if (iban === null || iban.trim() === '') return { ...org, iban: null, ibanKind: null };
	const normalized = normalizeIban(iban);
	return { ...org, iban: normalized, ibanKind: ibanKind(normalized) };
}

/** Whether an invoice can be finalized: the QR-bill needs a valid IBAN. */
export function canIssueInvoices(org: Pick<Organisation, 'iban'>): boolean {
	return org.iban !== null && isValidIban(org.iban);
}

export { organisationProblems } from '../setup/progress';

export const MemberRoleSchema = z.enum(['owner', 'admin', 'member']);
export type MemberRole = z.infer<typeof MemberRoleSchema>;

export const MemberSchema = EntityBaseSchema.extend({
	userId: UuidSchema,
	role: MemberRoleSchema,
	firstName: z.string().trim().max(100).nullable(),
	lastName: z.string().trim().max(100).nullable(),
	invitedAt: IsoDateTimeSchema.nullable(),
	acceptedAt: IsoDateTimeSchema.nullable()
});
export type Member = z.infer<typeof MemberSchema>;

export function memberFullName(member: Pick<Member, 'firstName' | 'lastName'>): string {
	return [member.firstName, member.lastName].filter(Boolean).join(' ').trim();
}

/** Name printed as sender on PDFs and as creditor on the QR-bill. */
export function senderName(
	org: Pick<Organisation, 'name'>,
	member: Pick<Member, 'firstName' | 'lastName'> | null,
	format: SenderNameFormat
): string {
	const personName = member ? memberFullName(member) : '';
	switch (format) {
		case 'company':
			return org.name;
		case 'name':
			return personName || org.name;
		case 'company_and_name':
			return personName ? `${org.name}, ${personName}` : org.name;
	}
}
