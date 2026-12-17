import { z } from 'zod';
import {
	EmailSchema,
	LanguageSchema,
	NameSchema,
	PercentSchema,
	RappenSchema,
	UuidSchema
} from '../shared/schemas';
import { AddressSchema, EntityBaseSchema, SoftDeletableSchema } from './base';

export const ClientTypeSchema = z.enum(['individual', 'company']);
export type ClientType = z.infer<typeof ClientTypeSchema>;

export const ClientSchema = SoftDeletableSchema.extend({
	type: ClientTypeSchema,
	/** Display name: company name for companies, "First Last" for individuals. */
	name: NameSchema,
	companyName: z.string().trim().max(200).nullable(),
	firstName: z.string().trim().max(100).nullable(),
	lastName: z.string().trim().max(100).nullable(),
	street: AddressSchema.shape.street,
	postalCode: AddressSchema.shape.postalCode,
	city: AddressSchema.shape.city,
	country: AddressSchema.shape.country,
	email: EmailSchema.nullable(),
	phone: z.string().trim().max(50).nullable(),
	website: z.string().trim().max(200).nullable(),
	vatNumber: z.string().trim().max(50).nullable(),
	notes: z.string().max(10_000).nullable(),
	tags: z.array(z.string().trim().min(1).max(50)).max(50),
	/** Document language for this client; null means the organisation's language. */
	language: LanguageSchema.nullable(),
	defaultHourlyRate: RappenSchema.nullable(),
	defaultPaymentTermsDays: z.number().int().min(0).max(365).nullable(),
	defaultDiscountPct: PercentSchema.nullable(),
	defaultDiscountName: z.string().trim().max(100).nullable()
});
export type Client = z.infer<typeof ClientSchema>;

export const ContactPersonSchema = EntityBaseSchema.extend({
	clientId: UuidSchema,
	firstName: z.string().trim().min(1).max(100),
	lastName: z.string().trim().min(1).max(100),
	role: z.string().trim().max(100).nullable(),
	email: EmailSchema.nullable(),
	phone: z.string().trim().max(50).nullable(),
	isPrimary: z.boolean()
});
export type ContactPerson = z.infer<typeof ContactPersonSchema>;

/** "Anna Muster" -> { firstName: "Anna", lastName: "Muster" }; single words become the last name. */
export function splitPersonName(name: string): { firstName: string | null; lastName: string } {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return { firstName: null, lastName: '' };
	if (parts.length === 1) return { firstName: null, lastName: parts[0] ?? '' };
	return { firstName: parts.slice(0, -1).join(' '), lastName: parts[parts.length - 1] ?? '' };
}

/**
 * Fills firstName/lastName for individuals from the display name when they are
 * empty, and keeps companyName in sync with name for companies.
 */
export function normalizeClientNames<
	T extends Pick<Client, 'type' | 'name' | 'companyName' | 'firstName' | 'lastName'>
>(client: T): T {
	if (client.type === 'individual') {
		if (client.firstName || client.lastName) return client;
		const { firstName, lastName } = splitPersonName(client.name);
		return { ...client, firstName, lastName: lastName || null };
	}
	return client.companyName ? client : { ...client, companyName: client.name };
}

/** Name as printed on documents and the QR-bill debtor. */
export function clientDisplayName(
	client: Pick<Client, 'type' | 'name' | 'companyName' | 'firstName' | 'lastName'>
): string {
	if (client.type === 'company' && client.companyName) return client.companyName;
	if (client.firstName && client.lastName) return `${client.firstName} ${client.lastName}`;
	return client.name;
}

/**
 * Exactly one contact may be primary. Marks `primaryId` as primary and clears the
 * rest; with null, the first contact becomes primary so a client never has none.
 */
export function withSinglePrimary<T extends { id: string; isPrimary: boolean }>(
	contacts: readonly T[],
	primaryId: string | null
): T[] {
	const known = primaryId !== null && contacts.some((c) => c.id === primaryId);
	const target = known ? primaryId : (contacts[0]?.id ?? null);
	return contacts.map((c) => ({ ...c, isPrimary: c.id === target }));
}

export function hasSinglePrimary(contacts: readonly { isPrimary: boolean }[]): boolean {
	const primaries = contacts.filter((c) => c.isPrimary).length;
	return contacts.length === 0 ? true : primaries === 1;
}
