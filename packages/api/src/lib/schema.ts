import { z } from '@hono/zod-openapi';

/**
 * Registers a schema under a component name in the OpenAPI document.
 * Zod 4 binds prototype methods onto each instance when it is constructed, so
 * schemas the core built before @hono/zod-openapi patched the prototype (and
 * anything derived from them with omit/extend) may lack `.openapi`. Calling the
 * prototype method explicitly works for every schema.
 */
export function named<T extends z.ZodType>(schema: T, name: string): T {
	const openapi = (z.ZodType.prototype as unknown as { openapi: (this: T, refId: string) => T })
		.openapi;
	return openapi.call(schema, name);
}
