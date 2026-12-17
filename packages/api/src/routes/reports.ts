import { createRoute, z } from '@hono/zod-openapi';
import {
	AnalyticsQuerySchema,
	AnalyticsReportSchema,
	analyticsReport,
	financialStatementPdfBytes,
	financialStatementYears,
	ok,
	type Result
} from '@offertio/core';
import { createRouter } from '../lib/app';
import { named } from '../lib/schema';
import { errorResponses, okResponses } from '../lib/errors';
import { fail, respond } from '../lib/respond';

const YearsResponse = named(z.object({ years: z.array(z.number().int()) }), 'StatementYears');

const yearsRoute = createRoute({
	method: 'get',
	path: '/reports/financial-statement/years',
	tags: ['reports'],
	summary: 'Years a year-end statement can be drawn up for',
	responses: okResponses(YearsResponse, 'Years, newest first')
});

// The path ends in /pdf so the web host counts it in the PDF rate limit bucket.
const pdfRoute = createRoute({
	method: 'get',
	path: '/reports/financial-statement/{year}/pdf',
	tags: ['reports'],
	summary: 'The year-end statement of a year, rendered on demand and never stored',
	request: { params: z.object({ year: z.coerce.number().int().min(2000).max(2100) }) },
	responses: {
		200: {
			description: 'PDF bytes',
			content: { 'application/pdf': { schema: z.string().openapi({ format: 'binary' }) } }
		},
		401: errorResponses[401],
		404: errorResponses[404],
		422: errorResponses[422]
	}
});

const analyticsRoute = createRoute({
	method: 'get',
	path: '/reports/analytics',
	tags: ['reports'],
	summary: 'The figures of the analytics page for a period; reads only',
	request: { query: AnalyticsQuerySchema },
	responses: okResponses(named(AnalyticsReportSchema, 'AnalyticsReport'), 'Analytics')
});

const asYears = (result: Result<number[]>) => (result.ok ? ok({ years: result.value }) : result);

export const reportsRouter = createRouter()
	.openapi(analyticsRoute, async (c) =>
		respond(c, await analyticsReport(c.var.ctx, c.var.scope, c.req.valid('query')), 200)
	)
	.openapi(yearsRoute, async (c) =>
		respond(c, asYears(await financialStatementYears(c.var.ctx, c.var.scope)), 200)
	)
	.openapi(pdfRoute, async (c) => {
		const { year } = c.req.valid('param');
		const result = await financialStatementPdfBytes(c.var.ctx, c.var.scope, { year });
		if (!result.ok) return fail(c, result.error);
		return c.body(result.value as unknown as ArrayBuffer, 200, {
			'content-type': 'application/pdf',
			'content-disposition': `attachment; filename="Jahresabschluss-${year}.pdf"`,
			'cache-control': 'private, no-store'
		}) as never;
	});
