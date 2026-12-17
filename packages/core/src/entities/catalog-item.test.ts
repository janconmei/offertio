import { describe, expect, it } from 'vitest';
import { CatalogItemSchema } from './catalog-item';

const item = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	deletedAt: null,
	name: 'Beratung',
	description: null,
	type: 'service',
	unit: 'hour',
	unitPrice: 15000,
	vatRate: 8.1,
	sku: null,
	isActive: true
};

describe('CatalogItemSchema', () => {
	it('accepts a service priced in Rappen', () => {
		expect(CatalogItemSchema.safeParse(item).success).toBe(true);
	});

	it('rejects negative prices, float prices and unknown rates or units', () => {
		expect(CatalogItemSchema.safeParse({ ...item, unitPrice: -1 }).success).toBe(false);
		expect(CatalogItemSchema.safeParse({ ...item, unitPrice: 150.0001 }).success).toBe(false);
		expect(CatalogItemSchema.safeParse({ ...item, vatRate: 7.7 }).success).toBe(false);
		expect(CatalogItemSchema.safeParse({ ...item, unit: 'litre' }).success).toBe(false);
	});
});
