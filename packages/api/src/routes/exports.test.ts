import { describe, expect, it, vi } from 'vitest';
import type { Scope } from '@offertio/core';
import { seedOrganisation, testContext, testScope } from '@offertio/core/testing';
import { API_BASE_PATH, createApi } from '../index';

function build(authenticated = true) {
	const ctx = testContext();
	seedOrganisation(ctx);
	const scope: Scope = testScope();
	const app = createApi({
		authenticate: async () => (authenticated ? scope : null),
		context: () => ctx
	});
	const headers = { 'content-type': 'application/json', 'x-requested-with': 'offertio' };
	const get = (path: string) => app.request(`${API_BASE_PATH}${path}`, { headers });
	const post = (path: string, body: unknown) =>
		app.request(`${API_BASE_PATH}${path}`, {
			method: 'POST',
			headers,
			body: JSON.stringify(body)
		});
	return { ctx, scope, get, post };
}

const client = { type: 'company', name: 'Beispiel AG', postalCode: '3000', city: 'Bern' };
const lines = [{ name: 'Konzept', quantity: 1, unit: 'hour', unitPrice: 15000, vatRate: 8.1 }];

async function seededPipeline(api: ReturnType<typeof build>) {
	const c = (await (await api.post('/clients', client)).json()) as { id: string };
	const p = (await (await api.post('/pipelines', { clientId: c.id, title: 'Website' })).json()) as {
		id: string;
	};
	return p.id;
}

describe('GET /exports/documents', () => {
	it('filters by type and date and returns one batched page', async () => {
		const api = build();
		const pipelineId = await seededPipeline(api);
		await api.post('/documents', {
			pipelineId,
			type: 'offer',
			issueDate: '2026-02-01',
			validUntil: '2026-03-01',
			lines
		});
		await api.post('/documents', { pipelineId, type: 'invoice', issueDate: '2026-05-01', lines });

		const perRow = vi.spyOn(api.ctx.repos.documentLines, 'listByDocument');
		const res = await api.get('/exports/documents?types=offer&from=2026-01-01&to=2026-12-31');
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			total: number;
			nextPage: number | null;
			documents: { document: { type: string }; pipelineTitle: string; lines: unknown[] }[];
		};
		expect(body.total).toBe(1);
		expect(body.nextPage).toBeNull();
		expect(body.documents[0]?.document.type).toBe('offer');
		expect(body.documents[0]?.pipelineTitle).toBe('Website');
		expect(body.documents[0]?.lines).toHaveLength(1);
		expect(perRow).not.toHaveBeenCalled();
	});

	it('rejects an unknown document type', async () => {
		expect((await build().get('/exports/documents?types=offer,nope')).status).toBe(400);
	});

	it('requires a caller', async () => {
		expect((await build(false).get('/exports/documents')).status).toBe(401);
	});
});

describe('GET /exports/sections/{section}', () => {
	it('returns the master data of the caller', async () => {
		const api = build();
		await seededPipeline(api);
		const res = await api.get('/exports/sections/master');
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			section: string;
			organisation: { id: string };
			clients: unknown[];
			numberSequences: unknown[];
		};
		expect(body.section).toBe('master');
		expect(body.organisation.id).toBe(api.scope.organisationId);
		expect(body.clients).toHaveLength(1);
		expect(body.numberSequences).toHaveLength(4);
	});

	it('answers for the other sections and refuses an unknown one', async () => {
		const api = build();
		expect((await (await api.get('/exports/sections/time')).json()) as object).toMatchObject({
			section: 'time',
			timeEntries: []
		});
		expect((await (await api.get('/exports/sections/expenses')).json()) as object).toMatchObject({
			section: 'expenses',
			expenses: []
		});
		expect((await api.get('/exports/sections/geheim')).status).toBe(400);
	});
});

describe('GET /exports/time-file', () => {
	async function withEntries(api: ReturnType<typeof build>) {
		const a = (await (await api.post('/projects', { name: 'Website' })).json()) as { id: string };
		const b = (await (await api.post('/projects', { name: 'Shop' })).json()) as { id: string };
		const entry = (projectId: string, date: string, isBillable: boolean) =>
			api.post('/time-entries', {
				projectId,
				date,
				startTime: '09:00',
				endTime: '10:00',
				isBillable
			});
		await entry(a.id, '2026-02-01', true);
		await entry(a.id, '2026-02-02', false);
		await entry(b.id, '2026-02-03', true);
		return { a, b };
	}
	type File = {
		groups: Record<string, { title: string }>;
		tasks: Record<string, { records: unknown[] }>;
	};
	const records = (file: File) =>
		Object.values(file.tasks).reduce((sum, task) => sum + task.records.length, 0);

	it('exports everything without filters', async () => {
		const api = build();
		await withEntries(api);
		const file = (await (await api.get('/exports/time-file')).json()) as File;
		expect(records(file)).toBe(3);
	});

	it('applies project and billable filters', async () => {
		const api = build();
		const { a } = await withEntries(api);
		const file = (await (
			await api.get(`/exports/time-file?projectId=${a.id}&billableOnly=true`)
		).json()) as File;
		expect(Object.values(file.groups).map((g) => g.title)).toEqual(['Website']);
		expect(records(file)).toBe(1);
	});

	it('is read back by the import preview', async () => {
		const api = build();
		await withEntries(api);
		const file = await (await api.get('/exports/time-file')).text();
		const preview = (await (
			await api.post('/imports/preview', { kind: 'time', csv: file })
		).json()) as { fileError: string | null; rows: { status: string; errors: unknown[] }[] };
		expect(preview.fileError).toBeNull();
		expect(preview.rows).toHaveLength(3);
		expect(preview.rows.every((r) => r.errors.length === 0)).toBe(true);
	});
});
