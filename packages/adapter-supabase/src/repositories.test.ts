import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import type { Scope, Uuid } from '@offertio/core';
import type { Db } from './client';
import { createRepositories } from './repositories';

const organisationId = '11111111-1111-4111-8111-111111111111' as Uuid;
const docA = '22222222-2222-4222-8222-222222222222' as Uuid;
const docB = '33333333-3333-4333-8333-333333333333' as Uuid;
const scope = { organisationId } as Scope;

const row = {
	id: '44444444-4444-4444-8444-444444444444',
	organisation_id: organisationId,
	created_at: '2026-03-01T10:00:00.000Z',
	updated_at: '2026-03-01T10:00:00.000Z',
	document_id: docA,
	position: 1,
	name: 'Konzept',
	description: null,
	quantity: 2,
	unit: 'hour',
	unit_price: 15000,
	discount_pct: null,
	vat_rate: 8.1,
	line_total: 30000,
	catalog_item_id: null,
	project_id: null
};

function repositories() {
	const urls: URL[] = [];
	const fetchStub = (async (input: string | URL) => {
		urls.push(new URL(String(input)));
		return new Response(JSON.stringify([row]), {
			status: 200,
			headers: { 'content-type': 'application/json' }
		});
	}) as unknown as typeof fetch;
	const db = createClient('http://db.test', 'anon', {
		db: { schema: 'v2' },
		global: { fetch: fetchStub }
	}) as Db;
	return { urls, repos: createRepositories(db) };
}

describe('expenses.listOccurrenceDates()', () => {
	it('reads only template and date of the copies, scoped to the organisation', async () => {
		const { urls, repos } = repositories();
		await repos.expenses.listOccurrenceDates(scope);

		expect(urls).toHaveLength(1);
		const params = urls[0]!.searchParams;
		expect(params.get('select')).toBe('parent_expense_id,date');
		expect(params.get('organisation_id')).toBe(`eq.${organisationId}`);
		expect(params.get('parent_expense_id')).toBe('not.is.null');
	});
});

describe('documentLines.listByDocuments()', () => {
	it('asks once, scoped to the organisation, ordered by position within each document', async () => {
		const { urls, repos } = repositories();
		const lines = await repos.documentLines.listByDocuments(scope, [docA, docB]);

		expect(lines.map((l) => l.name)).toEqual(['Konzept']);
		expect(urls).toHaveLength(1);
		const params = urls[0]!.searchParams;
		expect(params.get('organisation_id')).toBe(`eq.${organisationId}`);
		expect(params.get('document_id')).toBe(`in.(${docA},${docB})`);
		expect(params.get('order')).toBe('document_id.asc,position.asc,id.asc');
	});

	it('does not query without documents', async () => {
		const { urls, repos } = repositories();
		expect(await repos.documentLines.listByDocuments(scope, [])).toEqual([]);
		expect(urls).toHaveLength(0);
	});
});

describe('numberSequences.allocate()', () => {
	it.each([
		['issue year 2025 lies before the sequence year 2026', 'lies before'],
		['issue year 2029 is too far ahead', 'too far ahead']
	])('reports "%s" as a failed precondition instead of crashing', async (message, expected) => {
		const db = createClient('http://db.test', 'anon', {
			db: { schema: 'v2' },
			global: {
				fetch: (async () =>
					new Response(JSON.stringify({ code: '23514', message, details: null, hint: null }), {
						status: 400,
						headers: { 'content-type': 'application/json' }
					})) as unknown as typeof fetch
			}
		}) as Db;
		const result = await createRepositories(db).numberSequences.allocate(scope, 'invoice', 2029);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error.code).toBe('precondition_failed');
		expect(result.error.message).toContain(expected);
	});
});
