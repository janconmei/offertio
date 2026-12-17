import { describe, expect, it } from 'vitest';
import { testOrganisation } from '../testing/fixtures';
import { ClientSchema } from '../entities/client';
import {
	buildClientSnapshot,
	buildSenderSnapshot,
	qrCreditorName,
	senderHeaderNames
} from './snapshots';

const member = { firstName: 'Anna', lastName: 'Muster' };

describe('buildSenderSnapshot()', () => {
	it('copies the organisation and keeps the VAT number only when liable', () => {
		const org = testOrganisation({ vatNumber: 'CHE-123.456.789 MWST', vatLiable: false });
		const snapshot = buildSenderSnapshot(org, member);
		expect(snapshot).toMatchObject({
			name: 'Studio Muster',
			personName: 'Anna Muster',
			vatNumber: null,
			iban: org.iban
		});
		expect(
			buildSenderSnapshot({ ...org, vatLiable: true, vatMethod: 'effective' }, null).vatNumber
		).toBe('CHE-123.456.789 MWST');
		expect(buildSenderSnapshot(org, { firstName: null, lastName: null }).personName).toBeNull();
	});

	it('resolves header and creditor names per format', () => {
		const org = testOrganisation();
		const both = buildSenderSnapshot(
			{ ...org, pdfSenderNameFormat: 'company_and_name', pdfQrCreditorFormat: 'name' },
			member
		);
		expect(senderHeaderNames(both)).toEqual({ primary: 'Studio Muster', secondary: 'Anna Muster' });
		expect(qrCreditorName(both)).toBe('Anna Muster');
		const company = buildSenderSnapshot(org, member);
		expect(senderHeaderNames(company)).toEqual({ primary: 'Studio Muster', secondary: null });
		expect(qrCreditorName({ ...company, qrCreditorFormat: 'company_and_name' })).toBe(
			'Studio Muster, Anna Muster'
		);
		expect(qrCreditorName({ ...company, qrCreditorFormat: 'name', personName: null })).toBe(
			'Studio Muster'
		);
	});
});

describe('buildClientSnapshot()', () => {
	it('uses the display name and the primary contact', () => {
		const client = ClientSchema.parse({
			id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
			organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
			createdAt: '2026-01-01T00:00:00Z',
			updatedAt: '2026-01-01T00:00:00Z',
			deletedAt: null,
			type: 'individual',
			name: 'Peter Muster',
			companyName: null,
			firstName: 'Peter',
			lastName: 'Muster',
			street: null,
			postalCode: '4000',
			city: 'Basel',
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
		});
		expect(buildClientSnapshot(client, { firstName: 'Lea', lastName: 'Keller' })).toMatchObject({
			name: 'Peter Muster',
			street: null,
			contactName: 'Lea Keller'
		});
		expect(buildClientSnapshot(client, null).contactName).toBeNull();
	});
});
