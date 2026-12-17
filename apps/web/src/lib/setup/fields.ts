import {
	compactIban,
	ibanLooksPlausible,
	NET_RATES_ISSUE,
	netTaxRates,
	paymentTermsIssue
} from '$lib/settings/organisation-fields';

/**
 * What each autosaving step sends to PATCH /organisation. A field that cannot be
 * stored yet (a half-typed e-mail, say) is left out with a hint, so the rest of the
 * step still saves and the preview follows. Reasons are short and friendly.
 */
export interface StepSave<P> {
	payload: P;
	/** Field key -> why it is not sent yet. */
	hints: Record<string, string>;
}

export interface CompanyFields {
	name: string;
	street: string;
	postalCode: string;
	city: string;
	country: string;
	email: string;
	phone: string;
	website: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function companySave(fields: CompanyFields): StepSave<Partial<CompanyFields>> {
	const hints: Record<string, string> = {};
	const payload: Partial<CompanyFields> = {
		street: fields.street.trim(),
		postalCode: fields.postalCode.trim(),
		city: fields.city.trim(),
		country: fields.country,
		phone: fields.phone.trim() || null,
		website: fields.website.trim() || null
	} as Partial<CompanyFields>;
	if (fields.name.trim()) payload.name = fields.name.trim();
	else hints['name'] = 'Bitte gib deinen Firmen- oder Künstlernamen an.';
	if (fields.email.trim() === '') payload.email = '';
	else if (EMAIL.test(fields.email.trim())) payload.email = fields.email.trim();
	else hints['email'] = 'Das sieht noch nicht nach einer E-Mail-Adresse aus.';
	return { payload, hints };
}

export interface PaymentFields {
	iban: string;
	paymentTermsDays: string;
	roundTotalTo5: boolean;
}

export type PaymentPayload = {
	iban?: string | null;
	defaultPaymentTermsDays?: number;
	roundTotalTo5?: boolean;
};

/** The hint for a plausible IBAN comes back from the server, which checks the sum. */
export function paymentSave(fields: PaymentFields): StepSave<PaymentPayload> {
	const hints: Record<string, string> = {};
	const payload: PaymentPayload = { roundTotalTo5: fields.roundTotalTo5 };
	const iban = compactIban(fields.iban);
	if (iban === '') payload.iban = null;
	else if (ibanLooksPlausible(iban)) payload.iban = iban;
	else
		hints['iban'] =
			'Das sieht noch nicht nach einer IBAN aus. Eine Schweizer IBAN hat nach CH 19 Stellen.';
	const issue = paymentTermsIssue(fields.paymentTermsDays.trim());
	if (issue) hints['paymentTermsDays'] = issue;
	else payload.defaultPaymentTermsDays = Number(fields.paymentTermsDays.trim());
	return { payload, hints };
}

export interface VatFields {
	vatLiable: boolean;
	vatNumber: string;
	defaultVatRate: string;
	vatMethod: 'effective' | 'net_tax_rate';
	netTaxRate1: string;
	netTaxRate2: string;
}

export interface VatPayload {
	vatLiable: boolean;
	vatNumber: string | null;
	vatMethod: 'effective' | 'net_tax_rate' | null;
	netTaxRates: number[] | null;
	vatAccountingBasis: 'agreed' | null;
	defaultVatRate: number;
}

const VAT_NUMBER = /^CHE-\d{3}\.\d{3}\.\d{3}( (MWST|TVA|IVA))?$/;

/** Not liable clears everything; liable waits until number and method are complete. */
export function vatSave(fields: VatFields): StepSave<VatPayload | null> {
	if (!fields.vatLiable) {
		return {
			payload: {
				vatLiable: false,
				vatNumber: null,
				vatMethod: null,
				netTaxRates: null,
				vatAccountingBasis: null,
				defaultVatRate: Number(fields.defaultVatRate)
			},
			hints: {}
		};
	}
	const hints: Record<string, string> = {};
	if (!VAT_NUMBER.test(fields.vatNumber.trim()))
		hints['vatNumber'] = 'Noch nicht vollständig: Sie sieht aus wie CHE-123.456.789 MWST.';
	const useNetRates = fields.vatMethod === 'net_tax_rate';
	const { rates, valid } = netTaxRates(fields.netTaxRate1, fields.netTaxRate2);
	if (useNetRates && !valid) hints['netTaxRate'] = NET_RATES_ISSUE;
	if (Object.keys(hints).length > 0) return { payload: null, hints };
	return {
		payload: {
			vatLiable: true,
			vatNumber: fields.vatNumber.trim(),
			vatMethod: fields.vatMethod,
			netTaxRates: useNetRates ? rates : null,
			// Vereinbart is the Swiss default; adjustable in settings (docs/decisions.md, 3).
			vatAccountingBasis: 'agreed',
			defaultVatRate: Number(fields.defaultVatRate)
		},
		hints
	};
}

/** What the server said about a rejected PATCH, per field, in words. */
export function serverFieldHints(details: unknown): Record<string, string> {
	const issues = (details as { issues?: { path?: string }[] } | undefined)?.issues;
	if (!Array.isArray(issues)) return {};
	const hints: Record<string, string> = {};
	for (const issue of issues) {
		if (issue.path === 'iban' || issue.path === 'ibanKind')
			hints['iban'] = 'Diese IBAN stimmt nicht. Bitte prüfe sie nochmals.';
		else if (issue.path === 'vatNumber')
			hints['vatNumber'] = 'Noch nicht vollständig: Sie sieht aus wie CHE-123.456.789 MWST.';
		else if (issue.path === 'email')
			hints['email'] = 'Das sieht noch nicht nach einer E-Mail-Adresse aus.';
	}
	return hints;
}
