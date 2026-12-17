import { describe, expect, it } from 'vitest';
import {
	compactIban,
	groupIban,
	ibanHint,
	ibanKindHint,
	ibanLooksPlausible,
	ibanLooksWrong,
	netTaxRates,
	NET_RATES_ISSUE,
	paymentTermsIssue,
	previewNumber,
	validRate
} from './organisation-fields';

describe('iban fields', () => {
	it('groups and compacts as typed', () => {
		expect(groupIban('ch9300762011623852957')).toBe('CH93 0076 2011 6238 5295 7');
		expect(compactIban('ch93 0076')).toBe('CH930076');
	});

	it('only complains about a changed value', () => {
		expect(ibanLooksWrong('X', true)).toBe(true);
		expect(ibanLooksWrong('X', false)).toBe(false);
		expect(ibanLooksWrong('', true)).toBe(false);
		expect(ibanLooksPlausible('CH9300762011623852957')).toBe(true);
	});

	it('explains the kind once it is stored', () => {
		const iban = 'CH4431999123000889012';
		expect(ibanHint('', null, null)).toContain('Rechnungen');
		expect(ibanHint(iban, iban, 'qr_iban')).toContain('QR-IBAN');
		expect(ibanHint(iban, null, null)).toContain('geprüft');
		expect(ibanHint('XX', null, null)).toContain('nicht nach einer IBAN');
	});

	it('names the reference each kind of IBAN produces', () => {
		const iban = 'CH9300762011623852957';
		// A plain IBAN gets a Creditor Reference (SCOR) from the core, not an empty reference.
		expect(ibanHint(iban, iban, 'iban')).toContain('Creditor Reference (RF)');
		expect(ibanHint(iban, iban, 'iban')).not.toContain('ohne Referenz');
		expect(ibanKindHint('qr_iban')).toContain('QR-Referenz');
		expect(ibanKindHint('iban')).toContain('Creditor Reference (RF)');
		expect(ibanKindHint(null)).toBeNull();
	});

	it('promises no automatic matching of payments', () => {
		expect(ibanKindHint('qr_iban')).not.toContain('automatisch');
		expect(ibanKindHint('iban')).not.toContain('Vermerk');
	});
});

describe('payment terms', () => {
	it('accepts whole days up to a year', () => {
		expect(paymentTermsIssue('30')).toBeNull();
		expect(paymentTermsIssue('0')).toBeNull();
		expect(paymentTermsIssue('366')).toContain('0 bis 365');
		expect(paymentTermsIssue('7.5')).toContain('0 bis 365');
	});
});

describe('net tax rates', () => {
	it('needs a first rate and only valid ones', () => {
		expect(netTaxRates('6,2', '')).toEqual({ rates: [6.2], valid: true });
		expect(netTaxRates('', '6.2').valid).toBe(false);
		expect(netTaxRates('101', '').valid).toBe(false);
		expect(validRate(0)).toBe(true);
		expect(NET_RATES_ISSUE).toContain('Saldosteuersätze');
	});
});

describe('previewNumber', () => {
	it('fills the tokens without touching the counter', () => {
		expect(
			previewNumber({ nextValue: 7 }, { prefix: 'INV-', pattern: '{prefix}{year}-{n:3}' }, 2026)
		).toBe('INV-2026-007');
	});
});
