import { OpenAPIHono } from '@hono/zod-openapi';
import type { ApiDependencies, ApiEnv } from './lib/context';
import { thrownToResponse, toErrorResponse } from './lib/errors';
import { registerHealth } from './routes/health';
import { clientsRouter } from './routes/clients';
import { pipelinesRouter } from './routes/pipelines';
import { documentsRouter } from './routes/documents';
import { masterDataRouter } from './routes/master-data';
import { timeRouter } from './routes/time';
import { expensesRouter } from './routes/expenses';
import { trashRouter } from './routes/trash';
import { mailRouter } from './routes/mail';
import { filesRouter } from './routes/files';
import { crmRouter } from './routes/crm';
import { maintenanceRouter } from './routes/maintenance';
import { createFeedbackRouter } from './routes/feedback';
import { importsRouter } from './routes/imports';
import { reportsRouter } from './routes/reports';
import { exportsRouter } from './routes/exports';

export const API_BASE_PATH = '/api/v1';
export const OPENAPI_PATH = '/openapi.json';

export type { ApiDependencies } from './lib/context';

/**
 * Builds the HTTP API. The returned app is a plain Hono instance, so any host
 * (SvelteKit, Node, Workers, tests) can call `app.fetch(request)`.
 * No business logic here: routes map HTTP onto core use-cases.
 */
export function createApi(deps: ApiDependencies) {
	const app = new OpenAPIHono<ApiEnv>().basePath(API_BASE_PATH);

	registerHealth(app);

	app.doc31(OPENAPI_PATH, {
		openapi: '3.1.0',
		info: {
			title: 'Offertio API',
			version: '0.0.0'
		}
	});

	app.notFound((c) =>
		c.json({ code: 'not_found', message: `No route for ${c.req.method} ${c.req.path}` }, 404)
	);
	app.onError((error, c) => {
		const { body, status } = thrownToResponse(error);
		if (status === 500)
			console.error(
				'[api]',
				c.req.method,
				c.req.path,
				error instanceof Error ? error.message : error
			);
		return c.json(body, status);
	});

	// Everything below needs a caller. Health and the spec stay public (exact paths only).
	const publicPaths = new Set([`${API_BASE_PATH}/health`, `${API_BASE_PATH}${OPENAPI_PATH}`]);
	app.use('*', async (c, next) => {
		if (publicPaths.has(c.req.path)) return next();
		// Mutations need a custom header: browsers only send it from same-origin scripts, so a
		// cross-site form or fetch cannot reach a mutating route even with a cookie attached.
		if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && c.req.method !== 'OPTIONS') {
			if (c.req.header('x-requested-with') !== 'offertio') {
				return c.json(
					{ code: 'forbidden', message: 'Missing x-requested-with: offertio header' },
					403
				);
			}
		}
		const scope = await deps.authenticate(c.req.raw);
		if (!scope) {
			return c.json({ code: 'unauthenticated', message: 'Authentication required' }, 401);
		}
		c.set('scope', scope);
		c.set('ctx', await deps.context(scope));
		await next();
	});

	app.route('/', clientsRouter);
	app.route('/', pipelinesRouter);
	app.route('/', documentsRouter);
	app.route('/', masterDataRouter);
	app.route('/', timeRouter);
	app.route('/', expensesRouter);
	app.route('/', trashRouter);
	app.route('/', mailRouter);
	app.route('/', filesRouter);
	app.route('/', crmRouter);
	app.route('/', maintenanceRouter);
	app.route('/', createFeedbackRouter(deps));
	app.route('/', importsRouter);
	app.route('/', reportsRouter);
	app.route('/', exportsRouter);

	return app;
}

export type Api = ReturnType<typeof createApi>;
