import { createRoute, z } from '@hono/zod-openapi';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { ApiEnv } from '../lib/context';

export const HealthResponse = z
	.object({
		ok: z.literal(true)
	})
	.openapi('Health');

export const healthRoute = createRoute({
	method: 'get',
	path: '/health',
	tags: ['system'],
	summary: 'Liveness check',
	responses: {
		200: {
			description: 'The API is up',
			content: {
				'application/json': {
					schema: HealthResponse
				}
			}
		}
	}
});

export function registerHealth(app: OpenAPIHono<ApiEnv>): void {
	app.openapi(healthRoute, (c) => c.json({ ok: true }, 200));
}
