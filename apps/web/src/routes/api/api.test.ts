import { describe, expect, it } from 'vitest';
import type { RequestEvent } from './[...path]/$types';
import { fallback } from './[...path]/+server';

// The handler reads `request` and `cookies`; an anonymous event has no auth cookie.
function call(path: string, init?: RequestInit) {
	const cookies = {
		getAll: () => [],
		get: () => undefined,
		set: () => undefined,
		delete: () => undefined,
		serialize: () => ''
	};
	const event = {
		request: new Request(`http://localhost${path}`, init),
		cookies
	} as unknown as RequestEvent;
	return fallback(event);
}

describe('/api/[...path] mounts the Hono API', () => {
	it('answers GET /api/v1/health with { ok: true }', async () => {
		const res = await call('/api/v1/health');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
	});

	it('serves the OpenAPI document', async () => {
		const res = await call('/api/v1/openapi.json');
		expect(res.status).toBe(200);
		const doc = (await res.json()) as { paths: Record<string, unknown> };
		expect(Object.keys(doc.paths)).toContain('/api/v1/health');
	});

	it('answers 401 on business routes without a session cookie', async () => {
		const res = await call('/api/v1/clients');
		expect(res.status).toBe(401);
	});

	it('forwards other methods too', async () => {
		const res = await call('/api/v1/health', { method: 'POST' });
		expect(res.status).toBe(404);
	});
});
