import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/environment', () => ({ browser: true }));
const gotoMock = vi.fn();
vi.mock('$app/navigation', () => ({ goto: (...args: unknown[]) => gotoMock(...args) }));

import { clearApiCache, createApiClient, forgetCached } from './client';

function json(body: unknown, status = 200) {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

describe('api client cache (browser)', () => {
	let calls: { url: string; init?: RequestInit }[] = [];
	let responder: (url: string, init?: RequestInit) => Response | Promise<Response>;
	const fetchImpl = ((url: string, init?: RequestInit) => {
		calls.push({ url, init });
		return Promise.resolve(responder(url, init));
	}) as unknown as typeof fetch;

	beforeEach(() => {
		calls = [];
		clearApiCache();
		gotoMock.mockReset();
		responder = () => json({ ok: true });
		vi.useFakeTimers();
	});
	afterEach(() => vi.useRealTimers());

	it('serves repeated GETs from memory, keyed by path and query, until the TTL ends', async () => {
		const api = createApiClient(fetchImpl);
		await api.get('/clients');
		await api.get('/clients');
		await api.get('/clients?includeDeleted=true');
		expect(calls.map((c) => c.url)).toEqual([
			'/api/v1/clients',
			'/api/v1/clients?includeDeleted=true'
		]);
		vi.advanceTimersByTime(31_000);
		await api.get('/clients');
		expect(calls).toHaveLength(3);
	});

	it('clears on mutations and sends the client header with them', async () => {
		const api = createApiClient(fetchImpl);
		await api.get('/clients');
		await api.post('/clients', { name: 'x' });
		await api.get('/clients');
		expect(calls).toHaveLength(3);
		const headers = calls[1]?.init?.headers as Record<string, string>;
		expect(headers['x-requested-with']).toBe('offertio');
		expect((calls[0]?.init?.headers as Record<string, string>)['x-requested-with']).toBeUndefined();
	});

	it('does not let a GET that started before a mutation repopulate the cache', async () => {
		const api = createApiClient(fetchImpl);
		let release: (r: Response) => void = () => {};
		responder = (url) =>
			url.endsWith('/timer')
				? new Promise<Response>((resolve) => (release = resolve))
				: json({ ok: true });
		const slow = api.get('/timer'); // in flight (e.g. a hover preload)
		await api.post('/timer/stop'); // clears the cache
		release(json({ timer: { running: true } })); // stale answer arrives late
		await slow;
		responder = () => json({ timer: null });
		const fresh = await api.get<{ timer: unknown }>('/timer');
		expect(fresh.timer).toBeNull();
	});

	it('does not keep a GET that ran while a mutation was still under way', async () => {
		const api = createApiClient(fetchImpl);
		let finish: (response: Response) => void = () => undefined;
		responder = (_url, init) =>
			init?.method === 'PATCH'
				? new Promise<Response>((resolve) => (finish = resolve))
				: json({ stale: true });
		const saving = api.patch('/documents/1', { x: 1 });
		await api.get('/documents/1');
		finish(json({ ok: true }));
		await saving;
		responder = () => json({ stale: false });
		expect(await api.get('/documents/1')).toEqual({ stale: false });
	});

	it('can forget one cached path', async () => {
		const api = createApiClient(fetchImpl);
		await api.get('/timer');
		forgetCached('/timer');
		await api.get('/timer');
		expect(calls).toHaveLength(2);
	});

	it('sends the browser to the login on 401', async () => {
		const api = createApiClient(fetchImpl);
		responder = () => json({ code: 'unauthenticated', message: 'x' }, 401);
		await expect(api.get('/clients')).rejects.toMatchObject({ status: 401 });
		expect(gotoMock).toHaveBeenCalledTimes(1);
		expect(String(gotoMock.mock.calls[0]?.[0])).toContain('/auth/login?next=');
	});
});
