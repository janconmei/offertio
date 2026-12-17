import { createRoute, z } from '@hono/zod-openapi';
import {
	ActivitySchema,
	AddActivityInputSchema,
	CreateFollowUpInputSchema,
	FollowUpSchema,
	UpdateFollowUpInputSchema,
	UuidSchema,
	addActivity,
	createFollowUp,
	updateFollowUp
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { createdResponses, okResponses } from '../lib/errors';
import { named } from '../lib/schema';
import { respond } from '../lib/respond';

const ActivityResponse = named(ActivitySchema, 'Activity');
const FollowUpResponse = named(FollowUpSchema, 'FollowUp');
const idParam = z.object({ id: UuidSchema });
const json = <T extends z.ZodType>(schema: T) => ({
	body: { content: { 'application/json': { schema } } }
});

const postActivity = createRoute({
	method: 'post',
	path: '/clients/{id}/activities',
	tags: ['crm'],
	summary: 'Add a note, call or meeting to the client timeline',
	request: {
		params: idParam,
		...json(named(AddActivityInputSchema.omit({ clientId: true }), 'AddActivityInput'))
	},
	responses: createdResponses(ActivityResponse, 'Created activity')
});
const listClientFollowUps = createRoute({
	method: 'get',
	path: '/clients/{id}/follow-ups',
	tags: ['crm'],
	summary: 'Follow-ups of a client, earliest due first',
	request: { params: idParam },
	responses: okResponses(z.array(FollowUpResponse), 'Follow-ups')
});
const postFollowUp = createRoute({
	method: 'post',
	path: '/clients/{id}/follow-ups',
	tags: ['crm'],
	summary: 'Create a follow-up for a client',
	request: {
		params: idParam,
		...json(named(CreateFollowUpInputSchema.omit({ clientId: true }), 'CreateFollowUpInput'))
	},
	responses: createdResponses(FollowUpResponse, 'Created follow-up')
});
const listPendingFollowUps = createRoute({
	method: 'get',
	path: '/follow-ups',
	tags: ['crm'],
	summary: 'Pending follow-ups of the organisation',
	responses: okResponses(z.array(FollowUpResponse), 'Pending follow-ups')
});
const patchFollowUp = createRoute({
	method: 'patch',
	path: '/follow-ups/{id}',
	tags: ['crm'],
	summary: 'Reschedule, rename or close a follow-up',
	request: {
		params: idParam,
		...json(named(UpdateFollowUpInputSchema.omit({ followUpId: true }), 'UpdateFollowUpInput'))
	},
	responses: okResponses(FollowUpResponse, 'Updated follow-up')
});

export const crmRouter = createRouter()
	.openapi(postActivity, async (c) =>
		respond(
			c,
			await addActivity(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				clientId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(listClientFollowUps, async (c) =>
		c.json(await c.var.ctx.repos.followUps.listByClient(c.var.scope, c.req.valid('param').id), 200)
	)
	.openapi(postFollowUp, async (c) =>
		respond(
			c,
			await createFollowUp(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				clientId: c.req.valid('param').id
			}),
			201
		)
	)
	.openapi(listPendingFollowUps, async (c) =>
		c.json(await c.var.ctx.repos.followUps.listPending(c.var.scope), 200)
	)
	.openapi(patchFollowUp, async (c) =>
		respond(
			c,
			await updateFollowUp(c.var.ctx, c.var.scope, {
				...c.req.valid('json'),
				followUpId: c.req.valid('param').id
			}),
			200
		)
	);
