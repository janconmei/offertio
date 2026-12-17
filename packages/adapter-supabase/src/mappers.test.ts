import { describe, expect, it } from 'vitest';
import { ClientSchema, TimeEntrySchema } from '@offertio/core';
import { camelKey, fromRow, snakeKey, toRow } from './mappers';

describe('key mapping', () => {
	it('converts between camelCase and snake_case', () => {
		expect(snakeKey('defaultPaymentTermsDays')).toBe('default_payment_terms_days');
		expect(snakeKey('roundTotalTo5')).toBe('round_total_to_5');
		expect(snakeKey('sha256')).toBe('sha256');
		expect(camelKey('default_payment_terms_days')).toBe('defaultPaymentTermsDays');
		expect(camelKey('round_total_to_5')).toBe('roundTotalTo5');
		expect(camelKey('organisation_id')).toBe('organisationId');
	});

	it('round-trips a client through row shape and schema validation', () => {
		const client = ClientSchema.parse({
			id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
			organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
			createdAt: '2026-01-01T00:00:00+00:00',
			updatedAt: '2026-01-01T00:00:00+00:00',
			deletedAt: null,
			type: 'company',
			name: 'Kunde AG',
			companyName: 'Kunde AG',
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
			tags: ['a'],
			language: null,
			defaultHourlyRate: 15000,
			defaultPaymentTermsDays: 10,
			defaultDiscountPct: 5,
			defaultDiscountName: null
		});
		const row = toRow(client);
		expect(row['default_hourly_rate']).toBe(15000);
		expect(row['organisation_id']).toBe(client.organisationId);
		expect(fromRow(ClientSchema, row)).toEqual(client);
	});

	it('trims seconds from time columns', () => {
		const entry = fromRow(TimeEntrySchema, {
			id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
			organisation_id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
			created_at: '2026-01-01T00:00:00+00:00',
			updated_at: '2026-01-01T00:00:00+00:00',
			deleted_at: null,
			project_id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e01',
			task_id: null,
			member_id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e02',
			date: '2026-01-05',
			start_time: '09:00:00',
			end_time: '10:30:00',
			duration_minutes: 90,
			description: null,
			is_billable: true,
			document_line_id: null
		});
		expect(entry.startTime).toBe('09:00');
		expect(entry.endTime).toBe('10:30');
	});
});
