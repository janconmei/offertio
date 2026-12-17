import { createRoute, z } from '@hono/zod-openapi';
import {
	CatalogItemSchema,
	ClientSchema,
	ContactPersonSchema,
	CreateCatalogItemInputSchema,
	CreateContactPersonInputSchema,
	MemberSchema,
	NumberSequenceSchema,
	OrganisationSchema,
	SetupProgressSchema,
	TextTemplateSchema,
	UpdateCatalogItemInputSchema,
	UpdateClientInputSchema,
	UpdateContactPersonInputSchema,
	UpdateMemberProfileInputSchema,
	UpdateNumberSequenceInputSchema,
	UpdateOrganisationInputSchema,
	UpsertTextTemplateInputSchema,
	UuidSchema,
	completeOnboarding,
	createCatalogItem,
	createContactPerson,
	deleteCatalogItem,
	deleteClient,
	deleteContactPerson,
	domainError,
	err,
	getSetupProgress,
	ok,
	restoreClient,
	sampleDocumentPdf,
	updateCatalogItem,
	updateClient,
	updateContactPerson,
	updateMemberProfile,
	updateNumberSequence,
	updateOrganisation,
	upsertTextTemplate
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { createdResponses, errorResponses, okResponses, DeletedSchema } from '../lib/errors';
import { fail, respond } from '../lib/respond';

const idParam = z.object({ id: UuidSchema });
const json = <T extends z.ZodType>(schema: T) => ({
	body: { content: { 'application/json': { schema } } }
});

const OrganisationResponse = named(OrganisationSchema, 'Organisation');
const MemberResponse = named(MemberSchema, 'Member');
const SequenceResponse = named(NumberSequenceSchema, 'NumberSequence');
const TemplateResponse = named(TextTemplateSchema, 'TextTemplate');
const ContactResponse = named(ContactPersonSchema, 'ContactPerson');
const CatalogItemResponse = named(CatalogItemSchema, 'CatalogItem');
const ClientResponse = named(ClientSchema, 'Client');

// ---------------------------------------------------------------- organisation

const getOrganisation = createRoute({
	method: 'get',
	path: '/organisation',
	tags: ['organisation'],
	summary: 'The caller’s organisation with its members and number sequences',
	responses: okResponses(
		z
			.object({
				organisation: OrganisationResponse,
				members: z.array(MemberResponse),
				numberSequences: z.array(SequenceResponse)
			})
			.openapi('OrganisationView'),
		'Organisation'
	)
});

const patchOrganisation = createRoute({
	method: 'patch',
	path: '/organisation',
	tags: ['organisation'],
	summary: 'Update organisation settings',
	request: json(named(UpdateOrganisationInputSchema, 'UpdateOrganisationInput')),
	responses: okResponses(OrganisationResponse, 'Updated organisation')
});

const patchSequence = createRoute({
	method: 'patch',
	path: '/organisation/number-sequences/{id}',
	tags: ['organisation'],
	summary: 'Change prefix, pattern or yearly reset of a number sequence',
	request: {
		params: idParam,
		...json(
			named(UpdateNumberSequenceInputSchema.omit({ sequenceId: true }), 'UpdateNumberSequenceInput')
		)
	},
	responses: okResponses(SequenceResponse, 'Updated sequence')
});

const getSetup = createRoute({
	method: 'get',
	path: '/organisation/setup',
	tags: ['organisation'],
	summary: 'What is still missing, for the setup wizard and the dashboard checklist',
	responses: okResponses(
		z
			.object({
				progress: named(SetupProgressSchema, 'SetupProgress'),
				suggestions: z.record(z.string(), z.string())
			})
			.openapi('SetupView'),
		'Setup progress'
	)
});

const completeSetup = createRoute({
	method: 'post',
	path: '/organisation/setup/complete',
	tags: ['organisation'],
	summary: 'Finish or skip the setup wizard; idempotent',
	responses: okResponses(OrganisationResponse, 'Organisation with the wizard finished')
});

const samplePdf = createRoute({
	method: 'get',
	path: '/organisation/sample-pdf',
	tags: ['organisation'],
	summary: 'A watermarked sample invoice from the current settings; renders only, stores nothing',
	responses: {
		200: {
			description: 'PDF bytes',
			content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } }
		},
		...errorResponses
	}
});

const getMe = createRoute({
	method: 'get',
	path: '/me',
	tags: ['organisation'],
	summary: 'The caller’s membership',
	responses: okResponses(MemberResponse, 'Member')
});

const patchMe = createRoute({
	method: 'patch',
	path: '/me',
	tags: ['organisation'],
	summary: 'Update the caller’s name',
	request: json(named(UpdateMemberProfileInputSchema, 'UpdateMemberProfileInput')),
	responses: okResponses(MemberResponse, 'Updated member')
});

const listTemplates = createRoute({
	method: 'get',
	path: '/text-templates',
	tags: ['organisation'],
	summary: 'List text templates',
	responses: okResponses(z.array(TemplateResponse), 'Templates')
});

const putTemplate = createRoute({
	method: 'put',
	path: '/text-templates',
	tags: ['organisation'],
	summary: 'Create or replace a text template by kind and language',
	request: json(named(UpsertTextTemplateInputSchema, 'UpsertTextTemplateInput')),
	responses: okResponses(TemplateResponse, 'Template')
});

// ---------------------------------------------------------------- clients and contacts

const patchClient = createRoute({
	method: 'patch',
	path: '/clients/{id}',
	tags: ['clients'],
	summary: 'Update a client',
	request: {
		params: idParam,
		...json(named(UpdateClientInputSchema.omit({ clientId: true }), 'UpdateClientInput'))
	},
	responses: okResponses(ClientResponse, 'Updated client')
});

const deleteClientRoute = createRoute({
	method: 'delete',
	path: '/clients/{id}',
	tags: ['clients'],
	summary: 'Move a client to the trash',
	request: { params: idParam },
	responses: okResponses(ClientResponse, 'Trashed client')
});

const restoreClientRoute = createRoute({
	method: 'post',
	path: '/clients/{id}/restore',
	tags: ['clients'],
	summary: 'Restore a client from the trash',
	request: { params: idParam },
	responses: okResponses(ClientResponse, 'Restored client')
});

const listContacts = createRoute({
	method: 'get',
	path: '/clients/{id}/contacts',
	tags: ['clients'],
	summary: 'Contact persons of a client',
	request: { params: idParam },
	responses: okResponses(z.array(ContactResponse), 'Contacts')
});

const postContact = createRoute({
	method: 'post',
	path: '/clients/{id}/contacts',
	tags: ['clients'],
	summary: 'Add a contact person',
	request: {
		params: idParam,
		...json(
			named(CreateContactPersonInputSchema.omit({ clientId: true }), 'CreateContactPersonInput')
		)
	},
	responses: createdResponses(ContactResponse, 'Created contact')
});

const patchContact = createRoute({
	method: 'patch',
	path: '/contacts/{id}',
	tags: ['clients'],
	summary: 'Update a contact person',
	request: {
		params: idParam,
		...json(
			named(UpdateContactPersonInputSchema.omit({ contactId: true }), 'UpdateContactPersonInput')
		)
	},
	responses: okResponses(ContactResponse, 'Updated contact')
});

const deleteContact = createRoute({
	method: 'delete',
	path: '/contacts/{id}',
	tags: ['clients'],
	summary: 'Remove a contact person',
	request: { params: idParam },
	responses: okResponses(DeletedSchema, 'Deleted')
});

// ---------------------------------------------------------------- catalog

const listCatalog = createRoute({
	method: 'get',
	path: '/catalog-items',
	tags: ['catalog'],
	summary: 'List catalog items',
	request: { query: z.object({ includeInactive: z.enum(['true', 'false']).optional() }) },
	responses: okResponses(z.array(CatalogItemResponse), 'Catalog items')
});

const postCatalog = createRoute({
	method: 'post',
	path: '/catalog-items',
	tags: ['catalog'],
	summary: 'Create a catalog item',
	request: json(named(CreateCatalogItemInputSchema, 'CreateCatalogItemInput')),
	responses: createdResponses(CatalogItemResponse, 'Created item')
});

const patchCatalog = createRoute({
	method: 'patch',
	path: '/catalog-items/{id}',
	tags: ['catalog'],
	summary: 'Update a catalog item',
	request: {
		params: idParam,
		...json(named(UpdateCatalogItemInputSchema.omit({ itemId: true }), 'UpdateCatalogItemInput'))
	},
	responses: okResponses(CatalogItemResponse, 'Updated item')
});

const deleteCatalog = createRoute({
	method: 'delete',
	path: '/catalog-items/{id}',
	tags: ['catalog'],
	summary: 'Trash a catalog item, or deactivate it when used on finalized documents',
	request: { params: idParam },
	responses: okResponses(CatalogItemResponse, 'Trashed or deactivated item')
});

export const masterDataRouter = createRouter()
	.openapi(getOrganisation, async (c) => {
		const organisation = await c.var.ctx.repos.organisations.findById(c.var.scope.organisationId);
		if (!organisation) return fail(c, domainError('not_found', 'Organisation not found'));
		const members = await c.var.ctx.repos.members.listByOrganisation(c.var.scope);
		const sequences = await Promise.all(
			(['offer', 'invoice', 'delivery_note', 'credit_note'] as const).map((t) =>
				c.var.ctx.repos.numberSequences.findByType(c.var.scope, t)
			)
		);
		return c.json(
			{ organisation, members, numberSequences: sequences.filter((s) => s !== null) },
			200
		);
	})
	.openapi(patchOrganisation, async (c) =>
		respond(c, await updateOrganisation(c.var.ctx, c.var.scope, c.req.valid('json')), 200)
	)
	.openapi(patchSequence, async (c) =>
		respond(
			c,
			await updateNumberSequence(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				sequenceId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(getSetup, async (c) => respond(c, await getSetupProgress(c.var.ctx, c.var.scope), 200))
	.openapi(completeSetup, async (c) =>
		respond(c, await completeOnboarding(c.var.ctx, c.var.scope), 200)
	)
	.openapi(samplePdf, async (c) => {
		const result = await sampleDocumentPdf(c.var.ctx, c.var.scope);
		if (!result.ok) return fail(c, result.error);
		return c.body(result.value as unknown as ArrayBuffer, 200, {
			'content-type': 'application/pdf',
			'content-disposition': 'inline; filename="muster.pdf"',
			'cache-control': 'private, no-store'
		}) as never;
	})
	.openapi(getMe, async (c) => {
		const member = await c.var.ctx.repos.members.findById(c.var.scope, c.var.scope.memberId);
		if (!member) return fail(c, domainError('not_found', 'Member not found'));
		return c.json(member, 200);
	})
	.openapi(patchMe, async (c) =>
		respond(c, await updateMemberProfile(c.var.ctx, c.var.scope, c.req.valid('json')), 200)
	)
	.openapi(listTemplates, async (c) =>
		c.json(await c.var.ctx.repos.textTemplates.list(c.var.scope), 200)
	)
	.openapi(putTemplate, async (c) =>
		respond(c, await upsertTextTemplate(c.var.ctx, c.var.scope, c.req.valid('json')), 200)
	)
	.openapi(patchClient, async (c) =>
		respond(
			c,
			await updateClient(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				clientId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteClientRoute, async (c) =>
		respond(
			c,
			await deleteClient(c.var.ctx, c.var.scope, { clientId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(restoreClientRoute, async (c) =>
		respond(
			c,
			await restoreClient(c.var.ctx, c.var.scope, { clientId: c.req.valid('param').id }),
			200
		)
	)
	.openapi(listContacts, async (c) => {
		const client = await c.var.ctx.repos.clients.findById(c.var.scope, c.req.valid('param').id);
		if (!client) return fail(c, domainError('not_found', 'Client not found'));
		return c.json(await c.var.ctx.repos.contactPersons.listByClient(c.var.scope, client.id), 200);
	})
	.openapi(postContact, async (c) =>
		respond(
			c,
			await createContactPerson(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				clientId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(patchContact, async (c) =>
		respond(
			c,
			await updateContactPerson(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				contactId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteContact, async (c) => {
		const result = await deleteContactPerson(c.var.ctx, c.var.scope, {
			contactId: c.req.valid('param').id
		});
		return respond(c, result.ok ? ok({ ok: true as const }) : err(result.error), 200);
	})
	.openapi(listCatalog, async (c) =>
		c.json(
			await c.var.ctx.repos.catalogItems.list(c.var.scope, {
				includeInactive: c.req.valid('query').includeInactive === 'true'
			}),
			200
		)
	)
	.openapi(postCatalog, async (c) =>
		respond(c, await createCatalogItem(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(patchCatalog, async (c) =>
		respond(
			c,
			await updateCatalogItem(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				itemId: c.req.valid('param').id
			}),
			200
		)
	)
	.openapi(deleteCatalog, async (c) =>
		respond(
			c,
			await deleteCatalogItem(c.var.ctx, c.var.scope, { itemId: c.req.valid('param').id }),
			200
		)
	);
