import { z } from 'zod';
import { toIsoDateTime } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import {
	EmailSchema,
	LanguageSchema,
	NameSchema,
	NonNegativeRappenSchema,
	PercentSchema,
	RappenSchema,
	RichTextSchema,
	SwissVatNumberSchema,
	UuidSchema
} from '../shared/schemas';
import { CurrentVatRateSchema } from '../swiss/vat';
import { AddressSchema, UnitSchema } from '../entities/base';
import { CatalogItemTypeSchema, type CatalogItem } from '../entities/catalog-item';
import {
	ClientTypeSchema,
	hasSinglePrimary,
	normalizeClientNames,
	withSinglePrimary,
	type Client,
	type ContactPerson
} from '../entities/client';
import {
	OrganisationSchema,
	SenderNameFormatSchema,
	VatAccountingBasisSchema,
	VatMethodSchema,
	withIban,
	type Member,
	type Organisation
} from '../entities/organisation';
import { NumberPatternSchema, type NumberSequence } from '../entities/numbering';
import { TextTemplateKindSchema, type TextTemplate } from '../crosscutting/text-template';
import type { Scope, UseCaseContext } from '../ports';
import { touch } from './shared';

// ---------------------------------------------------------------- organisation

export const UpdateOrganisationInputSchema = z
	.object({
		name: NameSchema,
		street: z.string().trim().max(200),
		postalCode: z.string().trim().max(10),
		city: z.string().trim().max(100),
		country: AddressSchema.shape.country,
		/** Empty until onboarding is done; finalizing documents requires an address. */
		email: EmailSchema.or(z.literal('')),
		phone: z.string().trim().max(50).nullable(),
		website: z.string().trim().max(200).nullable(),
		iban: z.string().trim().nullable(),
		vatLiable: z.boolean(),
		vatNumber: SwissVatNumberSchema.nullable(),
		vatMethod: VatMethodSchema.nullable(),
		netTaxRates: z.array(z.number().min(0).max(100)).min(1).max(2).nullable(),
		vatAccountingBasis: VatAccountingBasisSchema.nullable(),
		defaultVatRate: CurrentVatRateSchema,
		defaultPaymentTermsDays: z.number().int().min(0).max(365),
		roundTotalTo5: z.boolean(),
		language: LanguageSchema,
		pdfSenderNameFormat: SenderNameFormatSchema,
		pdfQrCreditorFormat: SenderNameFormatSchema
	})
	.partial();
export type UpdateOrganisationInput = z.infer<typeof UpdateOrganisationInputSchema>;

/** Settings page. Owners and admins only; the IBAN kind is derived, never sent. */
export async function updateOrganisation(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateOrganisationInput
): Promise<Result<Organisation>> {
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	if (!member || member.role === 'member') {
		return err(domainError('forbidden', 'Only owners and admins change organisation settings'));
	}
	const current = await ctx.repos.organisations.findById(scope.organisationId);
	if (!current) return err(domainError('not_found', 'Organisation not found'));

	const { iban, ...rest } = input;
	let next: Organisation = { ...current, ...stripUndefined(rest) };
	if (iban !== undefined) next = withIban(next, iban);
	if (!next.vatLiable) {
		next = { ...next, vatMethod: null, netTaxRates: null, vatAccountingBasis: null };
	}
	// Same cross-field rules the persisted schema enforces, reported as a domain error.
	const parsed = OrganisationSchema.safeParse(next);
	if (!parsed.success) {
		return err(
			domainError('validation', 'Organisation settings are inconsistent', {
				issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
			})
		);
	}
	const stamped = { ...parsed.data, updatedAt: toIsoDateTime(ctx.clock.now()) };
	await ctx.repos.organisations.update(stamped);
	return ok(stamped);
}

export const UpdateNumberSequenceInputSchema = z.object({
	sequenceId: UuidSchema,
	prefix: z
		.string()
		.max(20)
		.regex(/^[A-Za-z0-9._-]*$/, 'Prefix: letters, digits, . _ -')
		.optional(),
	pattern: NumberPatternSchema.optional(),
	/** true: restart the counter every year; false: continuous. */
	yearly: z.boolean().optional()
});
export type UpdateNumberSequenceInput = z.infer<typeof UpdateNumberSequenceInputSchema>;

/** Prefix and pattern are editable; the counter itself is not (Invariante 2). */
export async function updateNumberSequence(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateNumberSequenceInput
): Promise<Result<NumberSequence>> {
	const sequences = await Promise.all(
		(['offer', 'invoice', 'delivery_note', 'credit_note'] as const).map((t) =>
			ctx.repos.numberSequences.findByType(scope, t)
		)
	);
	const current = sequences.find((s) => s?.id === input.sequenceId) ?? null;
	if (!current) return err(domainError('not_found', 'Number sequence not found'));
	const next: NumberSequence = {
		...current,
		prefix: input.prefix ?? current.prefix,
		pattern: input.pattern ?? current.pattern,
		year:
			input.yearly === undefined
				? current.year
				: input.yearly
					? (current.year ?? Number(ctx.clock.today().slice(0, 4)))
					: null
	};
	if (next.year !== null && !next.pattern.includes('{year}')) {
		return err(
			domainError('validation', 'A yearly sequence needs {year} in its pattern', {
				field: 'pattern'
			})
		);
	}
	const stamped = touch(ctx, next);
	await ctx.repos.numberSequences.save(scope, stamped);
	return ok(stamped);
}

export const UpdateMemberProfileInputSchema = z.object({
	firstName: z.string().trim().max(100).nullable(),
	lastName: z.string().trim().max(100).nullable()
});

export async function updateMemberProfile(
	ctx: UseCaseContext,
	scope: Scope,
	input: z.infer<typeof UpdateMemberProfileInputSchema>
): Promise<Result<Member>> {
	const member = await ctx.repos.members.findById(scope, scope.memberId);
	if (!member) return err(domainError('not_found', 'Member not found'));
	const stamped = touch(ctx, { ...member, firstName: input.firstName, lastName: input.lastName });
	await ctx.repos.members.update(scope, stamped);
	return ok(stamped);
}

// ---------------------------------------------------------------- text templates

export const UpsertTextTemplateInputSchema = z.object({
	kind: TextTemplateKindSchema,
	language: LanguageSchema.default('de'),
	name: z.string().trim().max(100).nullable().optional(),
	body: RichTextSchema
});
export type UpsertTextTemplateInput = z.infer<typeof UpsertTextTemplateInputSchema>;

export async function upsertTextTemplate(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpsertTextTemplateInput
): Promise<Result<TextTemplate>> {
	const existing = await ctx.repos.textTemplates.find(scope, input.kind, input.language);
	const now = toIsoDateTime(ctx.clock.now());
	const template: TextTemplate = existing
		? {
				...existing,
				name: input.name === undefined ? existing.name : input.name,
				body: input.body,
				updatedAt: now
			}
		: {
				id: ctx.ids.next(),
				organisationId: scope.organisationId,
				createdAt: now,
				updatedAt: now,
				kind: input.kind,
				language: input.language,
				name: input.name ?? null,
				body: input.body
			};
	await ctx.repos.textTemplates.save(scope, template);
	return ok(template);
}

// ---------------------------------------------------------------- clients

export const UpdateClientInputSchema = z
	.object({
		type: ClientTypeSchema,
		name: NameSchema,
		companyName: z.string().trim().max(200).nullable(),
		firstName: z.string().trim().max(100).nullable(),
		lastName: z.string().trim().max(100).nullable(),
		street: z.string().trim().max(200).nullable(),
		postalCode: AddressSchema.shape.postalCode,
		city: AddressSchema.shape.city,
		country: AddressSchema.shape.country,
		email: EmailSchema.nullable(),
		phone: z.string().trim().max(50).nullable(),
		website: z.string().trim().max(200).nullable(),
		vatNumber: z.string().trim().max(50).nullable(),
		notes: z.string().max(10_000).nullable(),
		tags: z.array(z.string().trim().min(1).max(50)).max(50),
		language: LanguageSchema.nullable(),
		defaultHourlyRate: RappenSchema.nullable(),
		defaultPaymentTermsDays: z.number().int().min(0).max(365).nullable(),
		defaultDiscountPct: PercentSchema.nullable(),
		defaultDiscountName: z.string().trim().max(100).nullable()
	})
	.partial()
	.extend({ clientId: UuidSchema });
export type UpdateClientInput = z.infer<typeof UpdateClientInputSchema>;

async function loadClient(
	ctx: UseCaseContext,
	scope: Scope,
	clientId: Uuid
): Promise<Result<Client>> {
	const client = await ctx.repos.clients.findById(scope, clientId);
	if (!client || client.deletedAt !== null)
		return err(domainError('not_found', 'Client not found', { clientId }));
	return ok(client);
}

export async function updateClient(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateClientInput
): Promise<Result<Client>> {
	const loaded = await loadClient(ctx, scope, input.clientId);
	if (!loaded.ok) return loaded;
	const { clientId, ...patch } = input;
	void clientId;
	const next = normalizeClientNames({ ...loaded.value, ...stripUndefined(patch) });
	const stamped = touch(ctx, { ...next, tags: [...new Set(next.tags)] });
	await ctx.repos.clients.update(scope, stamped);
	return ok(stamped);
}

/** Invariante 12: clients are never hard-deleted; the trash is a timestamp. */
export async function deleteClient(
	ctx: UseCaseContext,
	scope: Scope,
	input: { clientId: Uuid }
): Promise<Result<Client>> {
	const loaded = await loadClient(ctx, scope, input.clientId);
	if (!loaded.ok) return loaded;
	const stamped = touch(ctx, { ...loaded.value, deletedAt: toIsoDateTime(ctx.clock.now()) });
	await ctx.repos.clients.update(scope, stamped);
	return ok(stamped);
}

export async function restoreClient(
	ctx: UseCaseContext,
	scope: Scope,
	input: { clientId: Uuid }
): Promise<Result<Client>> {
	const client = await ctx.repos.clients.findById(scope, input.clientId);
	if (!client)
		return err(domainError('not_found', 'Client not found', { clientId: input.clientId }));
	const stamped = touch(ctx, { ...client, deletedAt: null });
	await ctx.repos.clients.update(scope, stamped);
	return ok(stamped);
}

// ---------------------------------------------------------------- contact persons

export const CreateContactPersonInputSchema = z.object({
	clientId: UuidSchema,
	firstName: z.string().trim().min(1).max(100),
	lastName: z.string().trim().min(1).max(100),
	role: z.string().trim().max(100).nullable().optional(),
	email: EmailSchema.nullable().optional(),
	phone: z.string().trim().max(50).nullable().optional(),
	isPrimary: z.boolean().optional()
});
export type CreateContactPersonInput = z.infer<typeof CreateContactPersonInputSchema>;

export const UpdateContactPersonInputSchema = CreateContactPersonInputSchema.omit({
	clientId: true
})
	.partial()
	.extend({ contactId: UuidSchema });
export type UpdateContactPersonInput = z.infer<typeof UpdateContactPersonInputSchema>;

/** Exactly one primary contact per client; the first contact becomes primary automatically. */
async function persistPrimary(
	ctx: UseCaseContext,
	scope: Scope,
	clientId: Uuid,
	primaryId: Uuid | null
): Promise<void> {
	const contacts = await ctx.repos.contactPersons.listByClient(scope, clientId);
	if (
		hasSinglePrimary(contacts) &&
		(primaryId === null || contacts.find((c) => c.id === primaryId)?.isPrimary)
	)
		return;
	for (const contact of withSinglePrimary(contacts, primaryId)) {
		const before = contacts.find((c) => c.id === contact.id);
		if (before && before.isPrimary !== contact.isPrimary)
			await ctx.repos.contactPersons.update(scope, touch(ctx, contact));
	}
}

export async function createContactPerson(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateContactPersonInput
): Promise<Result<ContactPerson>> {
	const client = await loadClient(ctx, scope, input.clientId);
	if (!client.ok) return client;
	const existing = await ctx.repos.contactPersons.listByClient(scope, input.clientId);
	const now = toIsoDateTime(ctx.clock.now());
	const contact: ContactPerson = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		clientId: input.clientId,
		firstName: input.firstName,
		lastName: input.lastName,
		role: input.role ?? null,
		email: input.email ?? null,
		phone: input.phone ?? null,
		isPrimary: input.isPrimary ?? existing.length === 0
	};
	if (contact.isPrimary) {
		for (const other of existing.filter((c) => c.isPrimary)) {
			await ctx.repos.contactPersons.update(scope, touch(ctx, { ...other, isPrimary: false }));
		}
	}
	await ctx.repos.contactPersons.insert(scope, contact);
	return ok(contact);
}

export async function updateContactPerson(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateContactPersonInput
): Promise<Result<ContactPerson>> {
	const contact = await ctx.repos.contactPersons.findById(scope, input.contactId);
	if (!contact) return err(domainError('not_found', 'Contact person not found'));
	const { contactId, isPrimary, ...patch } = input;
	void contactId;
	const next = touch(ctx, { ...contact, ...stripUndefined(patch) });
	await ctx.repos.contactPersons.update(scope, next);
	if (isPrimary === true) await persistPrimary(ctx, scope, contact.clientId, contact.id);
	if (isPrimary === false && contact.isPrimary)
		await persistPrimary(ctx, scope, contact.clientId, null);
	const after = await ctx.repos.contactPersons.findById(scope, contact.id);
	return ok(after ?? next);
}

export async function deleteContactPerson(
	ctx: UseCaseContext,
	scope: Scope,
	input: { contactId: Uuid }
): Promise<Result<void>> {
	const contact = await ctx.repos.contactPersons.findById(scope, input.contactId);
	if (!contact) return err(domainError('not_found', 'Contact person not found'));
	await ctx.repos.contactPersons.delete(scope, contact.id);
	if (contact.isPrimary) await persistPrimary(ctx, scope, contact.clientId, null);
	return ok(undefined);
}

// ---------------------------------------------------------------- catalog items

export const CreateCatalogItemInputSchema = z.object({
	name: NameSchema,
	description: z.string().max(10_000).nullable().optional(),
	type: CatalogItemTypeSchema,
	unit: UnitSchema,
	unitPrice: NonNegativeRappenSchema,
	vatRate: CurrentVatRateSchema,
	sku: z.string().trim().max(50).nullable().optional(),
	isActive: z.boolean().optional()
});
export type CreateCatalogItemInput = z.infer<typeof CreateCatalogItemInputSchema>;

export const UpdateCatalogItemInputSchema = CreateCatalogItemInputSchema.partial().extend({
	itemId: UuidSchema
});
export type UpdateCatalogItemInput = z.infer<typeof UpdateCatalogItemInputSchema>;

export async function createCatalogItem(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateCatalogItemInput
): Promise<Result<CatalogItem>> {
	const now = toIsoDateTime(ctx.clock.now());
	const item: CatalogItem = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		name: input.name,
		description: input.description ?? null,
		type: input.type,
		unit: input.unit,
		unitPrice: input.unitPrice,
		vatRate: input.vatRate,
		sku: input.sku ?? null,
		isActive: input.isActive ?? true
	};
	await ctx.repos.catalogItems.insert(scope, item);
	return ok(item);
}

export async function updateCatalogItem(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateCatalogItemInput
): Promise<Result<CatalogItem>> {
	const item = await ctx.repos.catalogItems.findById(scope, input.itemId);
	if (!item || item.deletedAt !== null)
		return err(domainError('not_found', 'Catalog item not found'));
	const { itemId, ...patch } = input;
	void itemId;
	const stamped = touch(ctx, { ...item, ...stripUndefined(patch) });
	await ctx.repos.catalogItems.update(scope, stamped);
	return ok(stamped);
}

/**
 * Invariante 12: an item used on a finalized document is deactivated instead of
 * trashed, so old documents keep their provenance.
 */
export async function deleteCatalogItem(
	ctx: UseCaseContext,
	scope: Scope,
	input: { itemId: Uuid }
): Promise<Result<CatalogItem>> {
	const item = await ctx.repos.catalogItems.findById(scope, input.itemId);
	if (!item || item.deletedAt !== null)
		return err(domainError('not_found', 'Catalog item not found'));
	const used = await ctx.repos.documentLines.isUsedOnFinalizedDocument(scope, {
		catalogItemId: item.id
	});
	const stamped = touch(
		ctx,
		used ? { ...item, isActive: false } : { ...item, deletedAt: toIsoDateTime(ctx.clock.now()) }
	);
	await ctx.repos.catalogItems.update(scope, stamped);
	return ok(stamped);
}

// ---------------------------------------------------------------- helpers

/** `undefined` means "leave as is" for PATCH-style inputs under exactOptionalPropertyTypes. */
export function stripUndefined<T extends object>(
	value: T
): { [K in keyof T]: Exclude<T[K], undefined> } {
	const out: Record<string, unknown> = {};
	for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = v;
	return out as { [K in keyof T]: Exclude<T[K], undefined> };
}
