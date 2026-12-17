import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { PAGE_SIZE, fetchAllPages, type PagedQuery } from './pagination';

/** A real PostgREST builder over a fake server that holds `total` rows. */
function server(total: number, failAtOffset?: number) {
	const urls: URL[] = [];
	const fetchStub = (async (input: string | URL) => {
		const url = new URL(String(input));
		urls.push(url);
		const offset = Number(url.searchParams.get('offset') ?? 0);
		const limit = Number(url.searchParams.get('limit') ?? 1000);
		if (offset === failAtOffset)
			return new Response(JSON.stringify({ message: 'boom', code: 'XX000' }), { status: 500 });
		const rows = Array.from({ length: Math.max(0, Math.min(limit, total - offset)) }, (_, i) => ({
			id: offset + i
		}));
		return new Response(JSON.stringify(rows), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});
	}) as unknown as typeof fetch;
	const db = createClient('http://db.test', 'anon', { global: { fetch: fetchStub } });
	const query = () => db.from('t').select('*').order('date') as unknown as PagedQuery;
	return { urls, query };
}

describe('fetchAllPages()', () => {
	it('walks past the server limit and returns every row in one list', async () => {
		const { urls, query } = server(PAGE_SIZE * 2 + 500);
		const { rows, error } = await fetchAllPages(query());
		expect(error).toBeNull();
		expect(rows).toHaveLength(PAGE_SIZE * 2 + 500);
		expect(new Set(rows.map((r) => (r as { id: number }).id)).size).toBe(PAGE_SIZE * 2 + 500);
		expect(urls.map((u) => u.searchParams.get('offset'))).toEqual(['0', '1000', '2000']);
	});

	it('adds the id as a stable tie-break exactly once', async () => {
		const { urls, query } = server(PAGE_SIZE + 1);
		await fetchAllPages(query());
		expect(urls.map((u) => u.searchParams.get('order'))).toEqual([
			'date.asc,id.asc',
			'date.asc,id.asc'
		]);
	});

	it('needs one request when the first page is short', async () => {
		const { urls, query } = server(3);
		const { rows } = await fetchAllPages(query());
		expect(rows).toHaveLength(3);
		expect(urls).toHaveLength(1);
	});

	it('reports an error on a later page instead of returning a partial list', async () => {
		const { query } = server(PAGE_SIZE * 2, PAGE_SIZE);
		const { rows, error } = await fetchAllPages(query());
		expect(error).not.toBeNull();
		expect(rows).toEqual([]);
	});
});
