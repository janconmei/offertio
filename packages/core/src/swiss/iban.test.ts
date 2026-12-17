import { describe, expect, it } from 'vitest';
import { formatIban, ibanKind, isQrIban, isValidIban, normalizeIban } from './iban';

// Public example IBANs (SIX / PostFinance documentation), not real accounts.
const PLAIN_IBAN = 'CH93 0076 2011 6238 5295 7';
const QR_IBAN = 'CH44 3199 9123 0008 8901 2';

describe('normalizeIban()', () => {
	it('strips whitespace and upper-cases', () => {
		expect(normalizeIban(' ch93 0076 2011 6238 5295 7 ')).toBe('CH9300762011623852957');
	});
});

describe('isValidIban()', () => {
	it('accepts IBANs with a correct mod-97 check', () => {
		expect(isValidIban(PLAIN_IBAN)).toBe(true);
		expect(isValidIban(QR_IBAN)).toBe(true);
		expect(isValidIban('DE89 3704 0044 0532 0130 00')).toBe(true);
	});

	it('rejects wrong check digits, lengths and characters', () => {
		expect(isValidIban('CH93 0076 2011 6238 5295 8')).toBe(false);
		expect(isValidIban('CH93 0076 2011 6238 5295')).toBe(false);
		expect(isValidIban('CH93 0076 2011 6238 5295 7X')).toBe(false);
		expect(isValidIban('')).toBe(false);
		expect(isValidIban('CH93-0076-2011-6238-5295-7')).toBe(false);
	});
});

describe('isQrIban() and ibanKind()', () => {
	it('detects the QR-IID range 30000 to 31999', () => {
		expect(isQrIban(QR_IBAN)).toBe(true);
		expect(isQrIban(PLAIN_IBAN)).toBe(false);
		expect(ibanKind(QR_IBAN)).toBe('qr_iban');
		expect(ibanKind(PLAIN_IBAN)).toBe('iban');
	});

	it('only applies to Swiss and Liechtenstein IBANs', () => {
		// German IBAN with digits in the QR range at positions 4-8 is still not a QR-IBAN.
		expect(isQrIban('DE89 3100 0044 0532 0130 00')).toBe(false);
	});
});

describe('formatIban()', () => {
	it('groups in blocks of four', () => {
		expect(formatIban('CH9300762011623852957')).toBe('CH93 0076 2011 6238 5295 7');
	});
});
