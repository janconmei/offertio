import { describe, expect, it } from 'vitest';
import {
	ClientSchema,
	clientDisplayName,
	hasSinglePrimary,
	normalizeClientNames,
	splitPersonName,
	withSinglePrimary
} from './client';

const base = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	deletedAt: null,
	type: 'company',
	name: 'Beispiel AG',
	companyName: 'Beispiel AG',
	firstName: null,
	lastName: null,
	street: null,
	postalCode: '3000',
	city: 'Bern',
	country: 'CH',
	email: null,
	phone: null,
	website: null,
	vatNumber: null,
	notes: null,
	tags: [],
	language: null,
	defaultHourlyRate: null,
	defaultPaymentTermsDays: null,
	defaultDiscountPct: null,
	defaultDiscountName: null
} satisfies Record<string, unknown>;

describe('ClientSchema', () => {
	it('needs only type, name, postal code and city', () => {
		expect(ClientSchema.safeParse(base).success).toBe(true);
	});

	it('rejects invalid optional values', () => {
		expect(ClientSchema.safeParse({ ...base, email: 'nope' }).success).toBe(false);
		expect(ClientSchema.safeParse({ ...base, defaultHourlyRate: 120.5 }).success).toBe(false);
		expect(ClientSchema.safeParse({ ...base, defaultDiscountPct: 101 }).success).toBe(false);
		expect(ClientSchema.safeParse({ ...base, tags: [''] }).success).toBe(false);
	});
});

describe('names', () => {
	it('splits a person name into first and last', () => {
		expect(splitPersonName('Anna Muster')).toEqual({ firstName: 'Anna', lastName: 'Muster' });
		expect(splitPersonName('Anna Maria Muster')).toEqual({
			firstName: 'Anna Maria',
			lastName: 'Muster'
		});
		expect(splitPersonName('Cher')).toEqual({ firstName: null, lastName: 'Cher' });
		expect(splitPersonName('  ')).toEqual({ firstName: null, lastName: '' });
	});

	it('derives first/last name for individuals only when missing', () => {
		const person = normalizeClientNames({
			type: 'individual',
			name: 'Anna Muster',
			companyName: null,
			firstName: null,
			lastName: null
		});
		expect(person).toMatchObject({ firstName: 'Anna', lastName: 'Muster' });

		const kept = normalizeClientNames({
			type: 'individual',
			name: 'Anna Muster',
			companyName: null,
			firstName: 'A.',
			lastName: 'M.'
		});
		expect(kept).toMatchObject({ firstName: 'A.', lastName: 'M.' });
	});

	it('copies the name into companyName for companies', () => {
		const company = normalizeClientNames({ ...ClientSchema.parse(base), companyName: null });
		expect(company.companyName).toBe('Beispiel AG');
	});

	it('chooses the display name like the old PDFs did', () => {
		expect(clientDisplayName(ClientSchema.parse(base))).toBe('Beispiel AG');
		expect(
			clientDisplayName({
				type: 'individual',
				name: 'X',
				companyName: null,
				firstName: 'Anna',
				lastName: 'Muster'
			})
		).toBe('Anna Muster');
		expect(
			clientDisplayName({
				type: 'individual',
				name: 'Fallback',
				companyName: null,
				firstName: null,
				lastName: null
			})
		).toBe('Fallback');
	});
});

describe('primary contact', () => {
	const contacts = [
		{ id: 'a', isPrimary: true },
		{ id: 'b', isPrimary: true },
		{ id: 'c', isPrimary: false }
	];

	it('leaves exactly one primary', () => {
		expect(hasSinglePrimary(contacts)).toBe(false);
		const fixed = withSinglePrimary(contacts, 'b');
		expect(fixed.map((c) => c.isPrimary)).toEqual([false, true, false]);
		expect(hasSinglePrimary(fixed)).toBe(true);
	});

	it('falls back to the first contact', () => {
		expect(withSinglePrimary(contacts, null).map((c) => c.isPrimary)).toEqual([true, false, false]);
		expect(withSinglePrimary(contacts, 'unknown').map((c) => c.isPrimary)).toEqual([
			true,
			false,
			false
		]);
		expect(hasSinglePrimary([])).toBe(true);
	});
});
