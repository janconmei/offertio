import { OpenAPIHono } from '@hono/zod-openapi';
import type { ApiEnv } from './context';
import { toErrorResponse } from './errors';

/** Sub-apps share this factory so validation errors look the same everywhere. */
export function createRouter(): OpenAPIHono<ApiEnv> {
	return new OpenAPIHono<ApiEnv>({
		defaultHook: (result, c) => {
			if (result.success) return;
			return c.json(
				toErrorResponse({
					code: 'validation',
					message: 'Request validation failed',
					details: { issues: result.error.issues }
				}),
				400
			);
		}
	});
}
