import { createRoute, z } from '@hono/zod-openapi';
import {
	CatalogItemSchema,
	ClientSchema,
	DocumentSchema,
	ExpenseSchema,
	PipelineSchema,
	ProjectSchema,
	TRASH_KINDS,
	TaskSchema,
	TimeEntrySchema,
	UuidSchema,
	countTrash,
	listTrash,
	restoreFromTrash
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { okResponses } from '../lib/errors';
import { respond } from '../lib/respond';

const TrashViewSchema = z
	.object({
		clients: z.array(ClientSchema),
		catalogItems: z.array(CatalogItemSchema),
		projects: z.array(ProjectSchema),
		tasks: z.array(TaskSchema),
		pipelines: z.array(PipelineSchema),
		documents: z.array(DocumentSchema),
		expenses: z.array(ExpenseSchema),
		timeEntries: z.array(TimeEntrySchema)
	})
	.openapi('TrashView');

const getTrash = createRoute({
	method: 'get',
	path: '/trash',
	tags: ['trash'],
	summary: 'Everything in the trash, by kind',
	responses: okResponses(TrashViewSchema, 'Trashed rows')
});

const getTrashCount = createRoute({
	method: 'get',
	path: '/trash/count',
	tags: ['trash'],
	summary: 'How many rows the trash lists',
	responses: okResponses(z.object({ count: z.number().int() }).openapi('TrashCount'), 'Count')
});

const restoreRoute = createRoute({
	method: 'post',
	path: '/trash/{kind}/{id}/restore',
	tags: ['trash'],
	summary: 'Restore a trashed row (projects bring their tasks and time entries back)',
	request: { params: z.object({ kind: z.enum(TRASH_KINDS), id: UuidSchema }) },
	responses: okResponses(
		z.object({ kind: z.enum(TRASH_KINDS), id: UuidSchema }).openapi('Restored'),
		'Restored'
	)
});

export const trashRouter = createRouter()
	.openapi(getTrash, async (c) => c.json(await listTrash(c.var.ctx, c.var.scope), 200))
	.openapi(getTrashCount, async (c) => c.json(await countTrash(c.var.ctx, c.var.scope), 200))
	.openapi(restoreRoute, async (c) =>
		respond(c, await restoreFromTrash(c.var.ctx, c.var.scope, c.req.valid('param')), 200)
	);
