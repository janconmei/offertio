import { describe, expect, it } from 'vitest';
import {
	createQrReference,
	createScorReference,
	formatQrReference,
	isValidQrReference,
	isValidScorReference,
	mod10Recursive,
	qrReferenceTypeFor
} from './qr-reference';

describe('mod10Recursive()', () => {
	it('matches the SIX reference implementation examples', () => {
		// 21 00000 00003 13947 14300 0901 -> check digit 7 (SIX QR-bill spec, Annex B)
		expect(mod10Recursive('21000000000313947143000901')).toBe(7);
		expect(mod10Recursive('00000000000000000000000000')).toBe(0);
	});
});

describe('createQrReference()', () => {
	it('left-pads to 26 digits and appends the check digit', () => {
		expect(createQrReference('313947143000901')).toBe('000000000003139471430009018');
		expect(createQrReference('21000000000313947143000901')).toBe('210000000003139471430009017');
	});

	it('rejects non-digits and overlong input', () => {
		expect(() => createQrReference('RF18')).toThrow();
		expect(() => createQrReference('1'.repeat(27))).toThrow();
	});
});

describe('isValidQrReference()', () => {
	it('checks length and check digit, ignoring spaces', () => {
		expect(isValidQrReference('210000000003139471430009017')).toBe(true);
		expect(isValidQrReference('21 00000 00003 13947 14300 09017')).toBe(true);
		expect(isValidQrReference('210000000003139471430009018')).toBe(false);
		expect(isValidQrReference('21000000000313947143000901')).toBe(false);
		expect(isValidQrReference('AltesFormatOhnePruefziffer')).toBe(false);
	});
});

describe('SCOR (ISO 11649) references', () => {
	it('creates RF references with mod-97 check digits', () => {
		expect(createScorReference('539007547034')).toBe('RF18539007547034');
		expect(createScorReference('INV2026001')).toBe('RF10INV2026001');
	});

	it('validates RF references', () => {
		expect(isValidScorReference('RF18539007547034')).toBe(true);
		expect(isValidScorReference('RF18 5390 0754 7034')).toBe(true);
		expect(isValidScorReference('RF19539007547034')).toBe(false);
		expect(isValidScorReference('539007547034')).toBe(false);
	});

	it('limits the body to 21 alphanumerics', () => {
		expect(() => createScorReference('A'.repeat(22))).toThrow();
		expect(() => createScorReference('with space')).toThrow();
	});
});

describe('formatting and type selection', () => {
	it('formats QRR in blocks of five from the right', () => {
		expect(formatQrReference('210000000003139471430009017')).toBe(
			'21 00000 00003 13947 14300 09017'
		);
	});

	it('derives the reference type from the IBAN kind', () => {
		expect(qrReferenceTypeFor('qr_iban')).toBe('QRR');
		expect(qrReferenceTypeFor('iban')).toBe('SCOR');
	});
});
