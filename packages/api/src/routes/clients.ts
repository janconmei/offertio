import { createRoute, z } from '@hono/zod-openapi';
import {
	ActivitySchema,
	ClientSchema,
	CreateClientInputSchema,
	UuidSchema,
	createClient,
	domainError,
	err,
	ok
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { createdResponses, okResponses } from '../lib/errors';
import { fail, respond } from '../lib/respond';

const ClientResponse = named(ClientSchema, 'Client');
const idParam = z.object({ id: UuidSchema });

const listClients = createRoute({
	method: 'get',
	path: '/clients',
	tags: ['clients'],
	summary: 'List clients',
	request: { query: z.object({ includeDeleted: z.enum(['true', 'false']).optional() }) },
	responses: okResponses(z.array(ClientResponse), 'Clients of the organisation')
});

const getClient = createRoute({
	method: 'get',
	path: '/clients/{id}',
	tags: ['clients'],
	summary: 'Get a client',
	request: { params: idParam },
	responses: okResponses(ClientResponse, 'The client')
});

const postClient = createRoute({
	method: 'post',
	path: '/clients',
	tags: ['clients'],
	summary: 'Create a client',
	request: {
		body: {
			content: {
				'application/json': { schema: named(CreateClientInputSchema, 'CreateClientInput') }
			}
		}
	},
	responses: createdResponses(ClientResponse, 'Created')
});

const listActivities = createRoute({
	method: 'get',
	path: '/clients/{id}/activities',
	tags: ['clients'],
	summary: 'Timeline of a client, newest first',
	request: { params: idParam },
	responses: okResponses(z.array(named(ActivitySchema, 'Activity')), 'Activities')
});

export const clientsRouter = createRouter()
	.openapi(listActivities, async (c) => {
		const client = await c.var.ctx.repos.clients.findById(c.var.scope, c.req.valid('param').id);
		if (!client) return fail(c, domainError('not_found', 'Client not found'));
		return c.json(await c.var.ctx.repos.activities.listByClient(c.var.scope, client.id), 200);
	})
	.openapi(listClients, async (c) => {
		const clients = await c.var.ctx.repos.clients.list(c.var.scope, {
			includeDeleted: c.req.valid('query').includeDeleted === 'true'
		});
		return c.json(clients, 200);
	})
	.openapi(getClient, async (c) => {
		// Trashed clients stay readable: their Vorgänge and finalized documents remain
		// reachable, and the detail page offers the restore.
		const client = await c.var.ctx.repos.clients.findById(c.var.scope, c.req.valid('param').id);
		return respond(c, client ? ok(client) : err(domainError('not_found', 'Client not found')), 200);
	})
	.openapi(postClient, async (c) =>
		respond(c, await createClient(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	);
