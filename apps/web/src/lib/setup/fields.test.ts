import { describe, expect, it } from 'vitest';
import { companySave, paymentSave, serverFieldHints, vatSave } from './fields';

const company = {
	name: 'Studio',
	street: 'Weg 1',
	postalCode: '8000',
	city: 'Bern',
	country: 'CH',
	email: 'a@b.ch',
	phone: '',
	website: ''
};

describe('companySave', () => {
	it('sends trimmed values and nulls empty optional fields', () => {
		const { payload, hints } = companySave({ ...company, name: ' Studio ', phone: '' });
		expect(payload).toMatchObject({ name: 'Studio', street: 'Weg 1', phone: null });
		expect(hints).toEqual({});
	});

	it('holds a half-typed e-mail back but still saves the rest', () => {
		const { payload, hints } = companySave({ ...company, email: 'hallo@' });
		expect(payload.email).toBeUndefined();
		expect(payload.street).toBe('Weg 1');
		expect(hints['email']).toContain('E-Mail');
	});

	it('never sends an empty name, which the server refuses', () => {
		const { payload, hints } = companySave({ ...company, name: '  ' });
		expect(payload.name).toBeUndefined();
		expect(hints['name']).toBeTruthy();
	});
});

describe('paymentSave', () => {
	it('sends a plausible IBAN compact', () => {
		const { payload } = paymentSave({
			iban: 'ch93 0076 2011 6238 5295 7',
			paymentTermsDays: '30',
			roundTotalTo5: true
		});
		expect(payload).toEqual({
			iban: 'CH9300762011623852957',
			defaultPaymentTermsDays: 30,
			roundTotalTo5: true
		});
	});

	it('clears the IBAN when empty', () => {
		expect(
			paymentSave({ iban: '', paymentTermsDays: '30', roundTotalTo5: false }).payload.iban
		).toBeNull();
	});

	it('holds implausible values back', () => {
		const { payload, hints } = paymentSave({
			iban: 'CH12',
			paymentTermsDays: '999',
			roundTotalTo5: true
		});
		expect(payload.iban).toBeUndefined();
		expect(payload.defaultPaymentTermsDays).toBeUndefined();
		expect(hints['iban']).toBeTruthy();
		expect(hints['paymentTermsDays']).toBeTruthy();
	});
});

describe('vatSave', () => {
	const base = {
		vatLiable: true,
		vatNumber: 'CHE-123.456.789 MWST',
		defaultVatRate: '8.1',
		vatMethod: 'effective' as const,
		netTaxRate1: '',
		netTaxRate2: ''
	};

	it('sends everything once complete', () => {
		expect(vatSave(base).payload).toEqual({
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'effective',
			netTaxRates: null,
			vatAccountingBasis: 'agreed',
			defaultVatRate: 8.1
		});
	});

	it('waits for a complete VAT number', () => {
		const { payload, hints } = vatSave({ ...base, vatNumber: 'CHE-1' });
		expect(payload).toBeNull();
		expect(hints['vatNumber']).toBeTruthy();
	});

	it('needs a rate for the net tax method', () => {
		const net = { ...base, vatMethod: 'net_tax_rate' as const };
		expect(vatSave(net).hints['netTaxRate']).toBeTruthy();
		expect(vatSave({ ...net, netTaxRate1: '6.2' }).payload?.netTaxRates).toEqual([6.2]);
	});

	it('clears everything when not liable', () => {
		expect(vatSave({ ...base, vatLiable: false }).payload).toMatchObject({
			vatLiable: false,
			vatNumber: null,
			vatMethod: null
		});
	});
});

describe('serverFieldHints', () => {
	it('names IBAN problems in words', () => {
		expect(
			serverFieldHints({ issues: [{ path: 'iban', message: 'Invalid IBAN' }] })['iban']
		).toContain('IBAN');
	});

	it('is empty for anything else', () => {
		expect(serverFieldHints(undefined)).toEqual({});
		expect(serverFieldHints({ issues: [{ path: 'name' }] })).toEqual({});
	});
});
