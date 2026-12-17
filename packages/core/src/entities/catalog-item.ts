import { z } from 'zod';
import { NameSchema, NonNegativeRappenSchema } from '../shared/schemas';
import { CurrentVatRateSchema } from '../swiss/vat';
import { SoftDeletableSchema, UnitSchema } from './base';

export const CatalogItemTypeSchema = z.enum(['product', 'service']);
export type CatalogItemType = z.infer<typeof CatalogItemTypeSchema>;

/** Price list entry. Documents copy name and price into their lines; nothing links live. */
export const CatalogItemSchema = SoftDeletableSchema.extend({
	name: NameSchema,
	description: z.string().max(10_000).nullable(),
	type: CatalogItemTypeSchema,
	unit: UnitSchema,
	unitPrice: NonNegativeRappenSchema,
	vatRate: CurrentVatRateSchema,
	sku: z.string().trim().max(50).nullable(),
	/** Items used in finalized documents are deactivated, never deleted. */
	isActive: z.boolean()
});
export type CatalogItem = z.infer<typeof CatalogItemSchema>;
