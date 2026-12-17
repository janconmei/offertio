import { validPaymentTerms } from '$lib/documents/draft-payload';

/**
 * Field-level rules for organisation data, shared by the settings form and the setup
 * wizard so the two cannot drift apart. The server's validation stays authoritative.
 */
export const COUNTRIES = [
	{ value: 'CH', label: 'Schweiz' },
	{ value: 'LI', label: 'Liechtenstein' },
	{ value: 'DE', label: 'Deutschland' },
	{ value: 'AT', label: 'Österreich' },
	{ value: 'FR', label: 'Frankreich' },
	{ value: 'IT', label: 'Italien' }
] as const;

export const NAME_FORMATS = [
	{ value: 'company', label: 'Firmenname' },
	{ value: 'company_and_name', label: 'Firmenname und Person' },
	{ value: 'name', label: 'Nur Person' }
] as const;

export const VAT_RATES = [
	{ value: '8.1', label: '8.1%' },
	{ value: '3.8', label: '3.8%' },
	{ value: '2.6', label: '2.6%' },
	{ value: '0', label: '0%' }
] as const;

export const groupIban = (value: string) =>
	value
		.replace(/\s/g, '')
		.toUpperCase()
		.replace(/(.{4})/g, '$1 ')
		.trim();

export const compactIban = (value: string) => value.replace(/\s/g, '').toUpperCase();

/** Shape only; the server checks the checksum and tells IBAN from QR-IBAN. */
export const ibanLooksPlausible = (compact: string) =>
	/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact);

export const ibanLooksWrong = (compact: string, changed: boolean) =>
	compact !== '' && changed && !ibanLooksPlausible(compact);

const PLAIN_IBAN_HINT = 'Normale IBAN erkannt: Rechnungen tragen eine Creditor Reference (RF).';

/**
 * What the stored IBAN means for invoices. Both kinds carry a reference in the QR part
 * (paymentReferenceFor in the core): QRR for a QR-IBAN, SCOR for a plain IBAN. Payments
 * are still recorded by hand, so the text promises no automatic matching.
 */
export function ibanKindHint(kind: string | null): string | null {
	if (kind === 'qr_iban') return 'QR-IBAN erkannt: Rechnungen tragen eine QR-Referenz.';
	if (kind === 'iban') return PLAIN_IBAN_HINT;
	return null;
}

export function ibanHint(compact: string, stored: string | null, kind: string | null): string {
	const changed = compact !== (stored ?? '').replace(/\s/g, '');
	if (compact === '') return 'Ohne IBAN lassen sich keine Rechnungen finalisieren.';
	if (ibanLooksWrong(compact, changed)) return 'Das sieht nicht nach einer IBAN aus.';
	if (changed) return 'Wird beim Speichern geprüft.';
	return ibanKindHint(kind) ?? PLAIN_IBAN_HINT;
}

export const parseRate = (value: string) => Number(value.trim().replace(',', '.'));
export const validRate = (value: number) => Number.isFinite(value) && value >= 0 && value <= 100;

/** Bitte-Text when the days do not fit; null when they do. */
export function paymentTermsIssue(terms: string): string | null {
	return validPaymentTerms(terms)
		? null
		: 'Bitte bei der Zahlungsfrist ganze Tage von 0 bis 365 eingeben.';
}

/** The filled-in rates, and whether the net tax rate method can use them. */
export function netTaxRates(rate1: string, rate2: string): { rates: number[]; valid: boolean } {
	const rates = [rate1, rate2].filter((r) => r.trim() !== '').map(parseRate);
	return { rates, valid: rate1.trim() !== '' && rates.every(validRate) };
}

export const NET_RATES_ISSUE = 'Bitte gültige Saldosteuersätze von 0 bis 100 eingeben.';

/** Same tokens the core knows: {prefix}, {year} and {n:<width>}. */
export function previewNumber(
	sequence: { nextValue: number },
	draft: { prefix: string; pattern: string },
	year = new Date().getFullYear()
): string {
	return draft.pattern.replace(
		/\{(prefix|year|n)(?::(\d))?\}/g,
		(_m, token: string, width?: string) =>
			token === 'prefix'
				? draft.prefix
				: token === 'year'
					? String(year)
					: String(sequence.nextValue).padStart(width ? Number(width) : 1, '0')
	);
}
