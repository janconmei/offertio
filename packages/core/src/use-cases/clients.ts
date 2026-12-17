import { z } from 'zod';
import { toIsoDateTime } from '../shared/dates';
import { ok, type Result } from '../shared/result';
import {
	EmailSchema,
	LanguageSchema,
	NameSchema,
	PercentSchema,
	RappenSchema
} from '../shared/schemas';
import { AddressSchema } from '../entities/base';
import { ClientTypeSchema, normalizeClientNames, type Client } from '../entities/client';
import type { Scope, UseCaseContext } from '../ports';

export const CreateClientInputSchema = z.object({
	type: ClientTypeSchema,
	name: NameSchema,
	companyName: z.string().trim().max(200).nullish(),
	firstName: z.string().trim().max(100).nullish(),
	lastName: z.string().trim().max(100).nullish(),
	street: z.string().trim().max(200).nullish(),
	postalCode: AddressSchema.shape.postalCode,
	city: AddressSchema.shape.city,
	country: AddressSchema.shape.country.default('CH'),
	email: EmailSchema.nullish(),
	phone: z.string().trim().max(50).nullish(),
	website: z.string().trim().max(200).nullish(),
	vatNumber: z.string().trim().max(50).nullish(),
	notes: z.string().max(10_000).nullish(),
	tags: z.array(z.string().trim().min(1).max(50)).max(50).default([]),
	language: LanguageSchema.nullish(),
	defaultHourlyRate: RappenSchema.nullish(),
	defaultPaymentTermsDays: z.number().int().min(0).max(365).nullish(),
	defaultDiscountPct: PercentSchema.nullish(),
	defaultDiscountName: z.string().trim().max(100).optional()
});
export type CreateClientInput = z.infer<typeof CreateClientInputSchema>;

export async function createClient(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateClientInput
): Promise<Result<Client>> {
	const now = toIsoDateTime(ctx.clock.now());
	const client: Client = normalizeClientNames({
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		type: input.type,
		name: input.name,
		companyName: input.companyName ?? null,
		firstName: input.firstName ?? null,
		lastName: input.lastName ?? null,
		street: input.street ?? null,
		postalCode: input.postalCode,
		city: input.city,
		country: input.country,
		email: input.email ?? null,
		phone: input.phone ?? null,
		website: input.website ?? null,
		vatNumber: input.vatNumber ?? null,
		notes: input.notes ?? null,
		tags: [...new Set(input.tags)],
		language: input.language ?? null,
		defaultHourlyRate: input.defaultHourlyRate ?? null,
		defaultPaymentTermsDays: input.defaultPaymentTermsDays ?? null,
		defaultDiscountPct: input.defaultDiscountPct ?? null,
		defaultDiscountName: input.defaultDiscountName ?? null
	});
	await ctx.repos.clients.insert(scope, client);
	return ok(client);
}
