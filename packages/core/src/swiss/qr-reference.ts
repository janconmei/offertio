import { z } from 'zod';
import type { IbanKind } from './iban';

/**
 * Payment references for the Swiss QR-bill.
 * QRR: 27 digits with a recursive mod-10 check digit, only with a QR-IBAN.
 * SCOR: ISO 11649 creditor reference (RF + 2 check digits + up to 21 chars), any IBAN.
 * NON: no reference.
 */
export const QrReferenceTypeSchema = z.enum(['QRR', 'SCOR', 'NON']);
export type QrReferenceType = z.infer<typeof QrReferenceTypeSchema>;

const MOD10_TABLE = [0, 9, 4, 6, 8, 2, 7, 1, 3, 5] as const;
const QRR_LENGTH = 27;
const SCOR_MAX_BODY = 21;

/** Recursive modulo-10 check digit as used for ESR/QRR references. */
export function mod10Recursive(digits: string): number {
	if (!/^\d*$/.test(digits)) throw new TypeError('mod10 input must be digits only');
	let carry = 0;
	for (const d of digits) {
		carry = MOD10_TABLE[(carry + Number(d)) % 10] ?? 0;
	}
	return (10 - carry) % 10;
}

/** Builds a 27-digit QRR from up to 26 digits (left-padded with zeros). */
export function createQrReference(body: string): string {
	const digits = body.replace(/\s+/g, '');
	if (!/^\d{1,26}$/.test(digits)) {
		throw new RangeError('QR reference body must be 1 to 26 digits');
	}
	const padded = digits.padStart(QRR_LENGTH - 1, '0');
	return padded + String(mod10Recursive(padded));
}

export function isValidQrReference(value: string): boolean {
	const digits = value.replace(/\s+/g, '');
	if (!/^\d{27}$/.test(digits)) return false;
	return mod10Recursive(digits.slice(0, 26)) === Number(digits[26]);
}

/** "21 00000 00003 13947 14300 09017" */
export function formatQrReference(value: string): string {
	const digits = value.replace(/\s+/g, '');
	const head = digits.slice(0, 2);
	const rest = digits.slice(2).match(/.{1,5}/g) ?? [];
	return [head, ...rest].join(' ');
}

/** ISO 11649: RF + check digits + alphanumeric body. */
export function createScorReference(body: string): string {
	const normalized = body.toUpperCase();
	if (!/^[A-Z0-9]{1,21}$/.test(normalized)) {
		throw new RangeError(`SCOR body must be 1 to ${SCOR_MAX_BODY} alphanumerics`);
	}
	const check = 98 - mod97(toNumericString(normalized + 'RF00'));
	return `RF${String(check).padStart(2, '0')}${normalized}`;
}

export function isValidScorReference(value: string): boolean {
	const normalized = value.replace(/\s+/g, '').toUpperCase();
	if (!/^RF\d{2}[A-Z0-9]{1,21}$/.test(normalized)) return false;
	return mod97(toNumericString(normalized.slice(4) + normalized.slice(0, 4))) === 1;
}

export function qrReferenceTypeFor(kind: IbanKind): QrReferenceType {
	return kind === 'qr_iban' ? 'QRR' : 'SCOR';
}

function toNumericString(input: string): string {
	let out = '';
	for (const char of input) {
		const code = char.charCodeAt(0);
		out += code >= 65 && code <= 90 ? String(code - 55) : char;
	}
	return out;
}

function mod97(digits: string): number {
	let remainder = 0;
	for (const d of digits) remainder = (remainder * 10 + Number(d)) % 97;
	return remainder;
}
