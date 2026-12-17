import { createRoute, z } from '@hono/zod-openapi';
import {
	CreatePipelineInputSchema,
	DocumentLineSchema,
	DocumentSchema,
	PaymentSchema,
	PipelineSchema,
	ReminderSchema,
	UpdatePipelineInputSchema,
	UuidSchema,
	createPipeline,
	deletePipeline,
	err,
	loadPipeline,
	ok,
	updatePipeline
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { createdResponses, okResponses } from '../lib/errors';
import { fail, respond } from '../lib/respond';

const PipelineResponse = named(PipelineSchema, 'Pipeline');
const PipelineWithDocuments = z
	.object({ pipeline: PipelineResponse, documents: z.array(DocumentSchema) })
	.openapi('PipelineWithDocuments');

const postPipeline = createRoute({
	method: 'post',
	path: '/pipelines',
	tags: ['pipelines'],
	summary: 'Create a pipeline (Vorgang)',
	request: {
		body: {
			content: {
				'application/json': { schema: named(CreatePipelineInputSchema, 'CreatePipelineInput') }
			}
		}
	},
	responses: createdResponses(PipelineResponse, 'Created')
});

const listPipelines = createRoute({
	method: 'get',
	path: '/pipelines',
	tags: ['pipelines'],
	summary: 'List pipelines with their documents',
	request: {
		query: z.object({
			includeArchived: z.enum(['true', 'false']).optional(),
			/** Only this client's pipelines (and their documents). */
			clientId: UuidSchema.optional()
		})
	},
	responses: okResponses(z.array(PipelineWithDocuments), 'Pipelines and documents')
});

const PipelineDetail = z
	.object({
		pipeline: PipelineResponse,
		documents: z.array(DocumentSchema),
		/** Lines of the live documents, in position order within each document. */
		lines: z.array(DocumentLineSchema),
		/** Live payments and reminders of the pipeline's invoices, so one request serves the page. */
		payments: z.array(PaymentSchema),
		reminders: z.array(ReminderSchema)
	})
	.openapi('PipelineDetail');

const getPipeline = createRoute({
	method: 'get',
	path: '/pipelines/{id}',
	tags: ['pipelines'],
	summary: 'Get a pipeline with its documents, their lines, payments and reminders',
	request: { params: z.object({ id: UuidSchema }) },
	responses: okResponses(PipelineDetail, 'Pipeline detail')
});

const patchPipeline = createRoute({
	method: 'patch',
	path: '/pipelines/{id}',
	tags: ['pipelines'],
	summary: 'Rename a pipeline or move it to another client',
	request: {
		params: z.object({ id: UuidSchema }),
		body: {
			content: {
				'application/json': {
					schema: named(UpdatePipelineInputSchema.omit({ pipelineId: true }), 'UpdatePipelineInput')
				}
			}
		}
	},
	responses: okResponses(PipelineResponse, 'Updated')
});

const deletePipelineRoute = createRoute({
	method: 'delete',
	path: '/pipelines/{id}',
	tags: ['pipelines'],
	summary: 'Trash a pipeline and its drafts; refused once a document is finalized',
	request: { params: z.object({ id: UuidSchema }) },
	responses: okResponses(z.object({ ok: z.literal(true) }), 'Trashed')
});

export const pipelinesRouter = createRouter()
	.openapi(listPipelines, async (c) => {
		const { includeArchived, clientId } = c.req.valid('query');
		const all = await c.var.ctx.repos.pipelines.list(c.var.scope, {
			includeArchived: includeArchived === 'true'
		});
		const pipelines = clientId ? all.filter((p) => p.clientId === clientId) : all;
		const ids = new Set(pipelines.map((p) => p.id));
		const documents = (await c.var.ctx.repos.documents.list(c.var.scope)).filter((d) =>
			ids.has(d.pipelineId)
		);
		return c.json(
			pipelines.map((pipeline) => ({
				pipeline,
				documents: documents.filter((d) => d.pipelineId === pipeline.id)
			})),
			200
		);
	})
	.openapi(postPipeline, async (c) =>
		respond(c, await createPipeline(c.var.ctx, c.var.scope, c.req.valid('json')), 201)
	)
	.openapi(patchPipeline, async (c) =>
		respond(
			c,
			await updatePipeline(c.var.ctx, c.var.scope, {
				pipelineId: c.req.valid('param').id,
				...c.req.valid('json')
			}),
			200
		)
	)
	.openapi(deletePipelineRoute, async (c) => {
		const result = await deletePipeline(c.var.ctx, c.var.scope, {
			pipelineId: c.req.valid('param').id
		});
		return respond(c, result.ok ? ok({ ok: true as const }) : err(result.error), 200);
	})
	.openapi(getPipeline, async (c) => {
		const pipeline = await loadPipeline(c.var.ctx, c.var.scope, c.req.valid('param').id);
		if (!pipeline.ok) return fail(c, pipeline.error);
		const documents = await c.var.ctx.repos.documents.listByPipeline(
			c.var.scope,
			pipeline.value.id
		);
		const live = documents.filter((d) => d.deletedAt === null);
		const invoices = live.filter((d) => d.type === 'invoice' && d.finalizedAt !== null);
		const invoiceIds = invoices.map((d) => d.id);
		const [lines, payments, reminders] = await Promise.all([
			c.var.ctx.repos.documentLines.listByDocuments(
				c.var.scope,
				live.map((d) => d.id)
			),
			c.var.ctx.repos.payments.listByDocuments(c.var.scope, invoiceIds),
			c.var.ctx.repos.reminders.listByDocuments(c.var.scope, invoiceIds)
		]);
		return c.json(
			{
				pipeline: pipeline.value,
				documents: live,
				lines,
				payments: payments.filter((p) => p.deletedAt === null),
				reminders
			},
			200
		);
	});
