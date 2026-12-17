import { describe, expect, it } from 'vitest';
import {
	ORGANISATION_DEFAULTS,
	OrganisationSchema,
	canIssueInvoices,
	organisationProblems,
	senderName,
	withIban,
	type Organisation
} from './organisation';

const base: Organisation = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	name: 'Studio Muster',
	street: 'Bahnhofstrasse 1',
	postalCode: '8001',
	city: 'Zürich',
	email: 'hallo@example.ch',
	...ORGANISATION_DEFAULTS
} as Organisation;

describe('OrganisationSchema', () => {
	it('accepts a minimal organisation with defaults', () => {
		expect(OrganisationSchema.safeParse(base).success).toBe(true);
	});

	it('requires VAT number and method when VAT liable; the accounting basis stays optional', () => {
		const result = OrganisationSchema.safeParse({ ...base, vatLiable: true });
		expect(result.success).toBe(false);
		const paths = result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
		expect(paths).toEqual(expect.arrayContaining(['vatNumber', 'vatMethod']));
		expect(paths).not.toContain('vatAccountingBasis');
		expect(
			OrganisationSchema.safeParse({
				...base,
				vatLiable: true,
				vatNumber: 'CHE-123.456.789 MWST',
				vatMethod: 'effective'
			}).success
		).toBe(true);
	});

	it('normalises the IBAN on parse', () => {
		const parsed = OrganisationSchema.parse({
			...base,
			iban: 'ch93 0076 2011 6238 5295 7',
			ibanKind: 'iban'
		});
		expect(parsed.iban).toBe('CH9300762011623852957');
	});

	it('accepts a VAT-liable organisation with the effective method', () => {
		const result = OrganisationSchema.safeParse({
			...base,
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'effective',
			vatAccountingBasis: 'agreed'
		});
		expect(result.success).toBe(true);
	});

	it('requires net tax rates for the net tax rate method and caps them at two', () => {
		const liable = {
			...base,
			vatLiable: true,
			vatNumber: 'CHE-123.456.789 MWST',
			vatMethod: 'net_tax_rate',
			vatAccountingBasis: 'received'
		};
		expect(OrganisationSchema.safeParse(liable).success).toBe(false);
		expect(OrganisationSchema.safeParse({ ...liable, netTaxRates: [6.2] }).success).toBe(true);
		expect(OrganisationSchema.safeParse({ ...liable, netTaxRates: [6.2, 3.7] }).success).toBe(true);
		expect(OrganisationSchema.safeParse({ ...liable, netTaxRates: [1, 2, 3] }).success).toBe(false);
	});

	it('validates the IBAN and insists that ibanKind matches', () => {
		expect(
			OrganisationSchema.safeParse({ ...base, iban: 'CH00 0000', ibanKind: 'iban' }).success
		).toBe(false);
		expect(
			OrganisationSchema.safeParse({ ...base, iban: 'CH4431999123000889012', ibanKind: 'iban' })
				.success
		).toBe(false);
		expect(
			OrganisationSchema.safeParse({ ...base, iban: 'CH4431999123000889012', ibanKind: 'qr_iban' })
				.success
		).toBe(true);
		expect(OrganisationSchema.safeParse({ ...base, iban: null, ibanKind: 'iban' }).success).toBe(
			false
		);
	});
});

describe('withIban()', () => {
	it('normalises and derives the kind', () => {
		const org = withIban(base, 'ch44 3199 9123 0008 8901 2');
		expect(org.iban).toBe('CH4431999123000889012');
		expect(org.ibanKind).toBe('qr_iban');
		expect(canIssueInvoices(org)).toBe(true);
	});

	it('clears both on empty input', () => {
		const org = withIban({ ...base, iban: 'CH9300762011623852957', ibanKind: 'iban' }, '  ');
		expect(org.iban).toBeNull();
		expect(org.ibanKind).toBeNull();
		expect(canIssueInvoices(org)).toBe(false);
	});
});

describe('senderName()', () => {
	const member = { firstName: 'Anna', lastName: 'Muster' };

	it('follows the configured format', () => {
		expect(senderName(base, member, 'company')).toBe('Studio Muster');
		expect(senderName(base, member, 'name')).toBe('Anna Muster');
		expect(senderName(base, member, 'company_and_name')).toBe('Studio Muster, Anna Muster');
	});

	it('falls back to the company when no person name exists', () => {
		expect(senderName(base, null, 'name')).toBe('Studio Muster');
		expect(senderName(base, { firstName: null, lastName: null }, 'company_and_name')).toBe(
			'Studio Muster'
		);
	});
});

describe('organisationProblems()', () => {
	it('lists what a fresh organisation still lacks', () => {
		const fresh = { ...base, street: '', postalCode: '', city: '', iban: null };
		expect(OrganisationSchema.safeParse(fresh).success).toBe(true);
		expect(organisationProblems(fresh, { forInvoice: false })).toEqual([
			'Strasse fehlt',
			'PLZ fehlt',
			'Ort fehlt'
		]);
		expect(organisationProblems(fresh, { forInvoice: true })).toContain('IBAN fehlt');
		expect(organisationProblems(base, { forInvoice: true })).toEqual(['IBAN fehlt']);
		expect(
			organisationProblems({ ...base, iban: 'CH9300762011623852957' }, { forInvoice: true })
		).toEqual([]);
		// Signup without an e-mail address (some auth providers) parses but blocks finalizing.
		expect(OrganisationSchema.safeParse({ ...base, email: '' }).success).toBe(true);
		expect(organisationProblems({ ...base, email: '' }, { forInvoice: false })).toEqual([
			'E-Mail fehlt'
		]);
	});
});
