import { createRoute, z } from '@hono/zod-openapi';
import {
	ActivitySchema,
	CatalogItemSchema,
	ClientSchema,
	ContactPersonSchema,
	DOCUMENT_TYPES,
	DocumentLineSchema,
	DocumentSchema,
	EXPORT_SECTIONS,
	ExpenseSchema,
	FollowUpSchema,
	IsoDateSchema,
	MemberSchema,
	NumberSequenceSchema,
	OrganisationSchema,
	PaymentSchema,
	PipelineSchema,
	ProjectSchema,
	ReminderSchema,
	TaskSchema,
	TextTemplateSchema,
	TimeEntrySchema,
	UuidSchema,
	exportDocuments,
	exportSection,
	exportTimeFile,
	type DocumentType
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { okResponses } from '../lib/errors';
import { respond } from '../lib/respond';

const ExportedDocumentSchema = z.object({
	document: DocumentSchema,
	pipelineTitle: z.string(),
	clientName: z.string(),
	lines: z.array(DocumentLineSchema),
	payments: z.array(PaymentSchema),
	reminders: z.array(ReminderSchema)
});

const ExportDocumentsResponse = named(
	z.object({
		total: z.number().int(),
		nextPage: z.number().int().nullable(),
		pipelines: z.array(PipelineSchema),
		documents: z.array(ExportedDocumentSchema)
	}),
	'ExportDocuments'
);

const SectionResponse = named(
	z.discriminatedUnion('section', [
		z.object({
			section: z.literal('master'),
			organisation: OrganisationSchema,
			members: z.array(MemberSchema),
			numberSequences: z.array(NumberSequenceSchema),
			textTemplates: z.array(TextTemplateSchema),
			clients: z.array(ClientSchema),
			contactPersons: z.array(ContactPersonSchema),
			catalogItems: z.array(CatalogItemSchema),
			pipelines: z.array(PipelineSchema),
			activities: z.array(ActivitySchema),
			followUps: z.array(FollowUpSchema)
		}),
		z.object({
			section: z.literal('time'),
			projects: z.array(ProjectSchema),
			tasks: z.array(TaskSchema),
			timeEntries: z.array(TimeEntrySchema)
		}),
		z.object({ section: z.literal('expenses'), expenses: z.array(ExpenseSchema) })
	]),
	'ExportSection'
);

const TimeFileResponse = named(
	z.object({
		groups: z.record(
			z.string(),
			z.object({ id: z.string(), title: z.string(), hourlyRate: z.number().int() })
		),
		tasks: z.record(
			z.string(),
			z.object({
				id: z.string(),
				title: z.string(),
				noTask: z.boolean().optional(),
				records: z.array(
					z.object({
						start: z.number().int(),
						end: z.number().int(),
						description: z.string().optional(),
						durationOnly: z.boolean().optional(),
						isBillable: z.boolean().optional()
					})
				)
			})
		),
		nodes: z.array(z.object({ id: z.string(), parent: z.string().optional() }))
	}),
	'TimeFile'
);

const TypesQuery = z
	.string()
	.regex(new RegExp(`^(${DOCUMENT_TYPES.join('|')})(,(${DOCUMENT_TYPES.join('|')}))*$`))
	.openapi({ description: 'Comma-separated document types', example: 'offer,invoice' });

const documentsRoute = createRoute({
	method: 'get',
	path: '/exports/documents',
	tags: ['exports'],
	summary: 'One page of the documents with lines, payments and reminders; reads only',
	request: {
		query: z.object({
			page: z.coerce.number().int().min(0).default(0),
			from: IsoDateSchema.optional(),
			to: IsoDateSchema.optional(),
			types: TypesQuery.optional()
		})
	},
	responses: okResponses(ExportDocumentsResponse, 'A page of documents')
});

const sectionRoute = createRoute({
	method: 'get',
	path: '/exports/sections/{section}',
	tags: ['exports'],
	summary: 'One part of the complete data export; reads only',
	request: { params: z.object({ section: z.enum(EXPORT_SECTIONS) }) },
	responses: okResponses(SectionResponse, 'The rows of this part')
});

const timeFileRoute = createRoute({
	method: 'get',
	path: '/exports/time-file',
	tags: ['exports'],
	summary: 'Time entries as a file the time import reads again; reads only',
	request: {
		query: z.object({
			from: IsoDateSchema.optional(),
			to: IsoDateSchema.optional(),
			projectId: UuidSchema.optional(),
			billableOnly: z.enum(['true', 'false']).optional()
		})
	},
	responses: okResponses(TimeFileResponse, 'Groups, tasks and records')
});

export const exportsRouter = createRouter()
	.openapi(documentsRoute, async (c) => {
		const { page, from, to, types } = c.req.valid('query');
		return respond(
			c,
			await exportDocuments(c.var.ctx, c.var.scope, {
				page,
				...(from ? { from } : {}),
				...(to ? { to } : {}),
				...(types ? { types: types.split(',') as DocumentType[] } : {})
			}),
			200
		);
	})
	.openapi(sectionRoute, async (c) =>
		respond(c, await exportSection(c.var.ctx, c.var.scope, c.req.valid('param').section), 200)
	)
	.openapi(timeFileRoute, async (c) => {
		const { from, to, projectId, billableOnly } = c.req.valid('query');
		return respond(
			c,
			await exportTimeFile(c.var.ctx, c.var.scope, {
				...(from ? { from } : {}),
				...(to ? { to } : {}),
				...(projectId ? { projectId } : {}),
				billableOnly: billableOnly === 'true'
			}),
			200
		);
	});
