import { z } from 'zod';

/**
 * IBAN handling for the organisation's bank account. The IBAN kind decides which
 * QR reference type an invoice must carry (QR-IBAN -> QRR, plain IBAN -> SCOR or NON).
 */
export const IbanKindSchema = z.enum(['iban', 'qr_iban']);
export type IbanKind = z.infer<typeof IbanKindSchema>;

const IBAN_PATTERN = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
const QR_IID_MIN = 30000;
const QR_IID_MAX = 31999;

export function normalizeIban(iban: string): string {
	return iban.replace(/\s+/g, '').toUpperCase();
}

/** ISO 13616 mod-97 check. */
export function isValidIban(iban: string): boolean {
	const normalized = normalizeIban(iban);
	if (!IBAN_PATTERN.test(normalized)) return false;
	if (!hasExpectedLength(normalized)) return false;
	const rearranged = normalized.slice(4) + normalized.slice(0, 4);
	return mod97(rearranged) === 1;
}

/** QR-IBANs (CH/LI) carry an IID between 30000 and 31999 at positions 5 to 9. */
export function isQrIban(iban: string): boolean {
	const normalized = normalizeIban(iban);
	if (!isValidIban(normalized)) return false;
	if (!normalized.startsWith('CH') && !normalized.startsWith('LI')) return false;
	const iid = Number.parseInt(normalized.slice(4, 9), 10);
	return iid >= QR_IID_MIN && iid <= QR_IID_MAX;
}

export function ibanKind(iban: string): IbanKind {
	return isQrIban(iban) ? 'qr_iban' : 'iban';
}

/** "CH93 0076 2011 6238 5295 7" */
export function formatIban(iban: string): string {
	return normalizeIban(iban).replace(/(.{4})(?=.)/g, '$1 ');
}

/** Letters become two digits (A=10 ... Z=35); the remainder is reduced chunk by chunk. */
function mod97(input: string): number {
	let remainder = 0;
	for (const char of input) {
		const code = char.charCodeAt(0);
		const digits = code >= 65 && code <= 90 ? String(code - 55) : char;
		for (const d of digits) {
			remainder = (remainder * 10 + Number(d)) % 97;
		}
	}
	return remainder;
}

const IBAN_LENGTHS: Record<string, number> = {
	CH: 21,
	LI: 21,
	DE: 22,
	AT: 20,
	FR: 27,
	IT: 27
};

function hasExpectedLength(normalized: string): boolean {
	const expected = IBAN_LENGTHS[normalized.slice(0, 2)];
	return expected === undefined || normalized.length === expected;
}
