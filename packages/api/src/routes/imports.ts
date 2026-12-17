import { createRoute, z } from '@hono/zod-openapi';
import { PreviewImportInputSchema, IMPORT_KINDS, previewImport } from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { okResponses } from '../lib/errors';
import { respond } from '../lib/respond';

const PreviewRow = z.object({
	row: z.number().int(),
	status: z.enum(['ok', 'duplicate', 'error']),
	label: z.string(),
	errors: z.array(z.object({ column: z.string(), message: z.string() })),
	input: z.record(z.string(), z.unknown()).nullable(),
	target: z
		.object({
			project: z.string(),
			task: z.string(),
			hourlyRate: z.number().int().optional(),
			projectId: z.string().nullable(),
			taskId: z.string().nullable()
		})
		.nullable()
});

const PreviewResponse = named(
	z.object({
		kind: z.enum(IMPORT_KINDS),
		rowCount: z.number().int(),
		fileError: z.string().nullable(),
		rows: z.array(PreviewRow)
	}),
	'ImportPreview'
);

const previewRoute = createRoute({
	method: 'post',
	path: '/imports/preview',
	tags: ['imports'],
	summary: 'Check a CSV file row by row; writes nothing',
	request: {
		body: {
			content: {
				'application/json': { schema: named(PreviewImportInputSchema, 'PreviewImportInput') }
			}
		}
	},
	responses: okResponses(PreviewResponse, 'What an import of this file would do')
});

export const importsRouter = createRouter().openapi(previewRoute, async (c) =>
	respond(c, await previewImport(c.var.ctx, c.var.scope, c.req.valid('json')), 200)
);
