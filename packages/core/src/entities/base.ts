import { z } from 'zod';
import { IsoDateTimeSchema, UuidSchema } from '../shared/schemas';

/** Every business table carries these columns (docs/datenmodell.md, Konventionen). */
export const EntityBaseSchema = z.object({
	id: UuidSchema,
	organisationId: UuidSchema,
	createdAt: IsoDateTimeSchema,
	updatedAt: IsoDateTimeSchema
});
export type EntityBase = z.infer<typeof EntityBaseSchema>;

/** Rows that go to the trash instead of being deleted. */
export const SoftDeletableSchema = EntityBaseSchema.extend({
	deletedAt: IsoDateTimeSchema.nullable()
});
export type SoftDeletable = z.infer<typeof SoftDeletableSchema>;

export const DOCUMENT_TYPES = ['offer', 'invoice', 'delivery_note', 'credit_note'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
export const DocumentTypeSchema = z.enum(DOCUMENT_TYPES);

export const UNITS = ['piece', 'hour', 'day', 'flat', 'km', 'm2', 'm3', 'kg'] as const;
export type Unit = (typeof UNITS)[number];
export const UnitSchema = z.enum(UNITS);

export const AddressSchema = z.object({
	street: z.string().trim().max(200).nullable(),
	postalCode: z.string().trim().min(1).max(10),
	city: z.string().trim().min(1).max(100),
	country: z.string().regex(/^[A-Z]{2}$/, 'ISO 3166-1 alpha-2 country code')
});
export type Address = z.infer<typeof AddressSchema>;
