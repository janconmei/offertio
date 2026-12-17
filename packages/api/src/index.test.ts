import { describe, expect, it, vi } from 'vitest';
import type { Scope } from '@offertio/core';
import { seedOrganisation, testContext, testScope } from '@offertio/core/testing';
import { API_BASE_PATH, OPENAPI_PATH, createApi, type ApiDependencies } from './index';

/** API bound to in-memory repositories; `authenticated` decides whether a caller exists. */
function build(options: { authenticated?: boolean; feedback?: ApiDependencies['feedback'] } = {}) {
	const ctx = testContext();
	seedOrganisation(ctx);
	const scope: Scope = testScope();
	const app = createApi({
		authenticate: async () => (options.authenticated === false ? null : scope),
		context: () => ctx,
		...(options.feedback ? { feedback: options.feedback } : {})
	});
	const call = (path: string, init?: RequestInit) =>
		app.request(`${API_BASE_PATH}${path}`, {
			...init,
			headers: {
				'content-type': 'application/json',
				'x-requested-with': 'offertio',
				...(init?.headers ?? {})
			}
		});
	const post = (path: string, body: unknown) =>
		call(path, { method: 'POST', body: JSON.stringify(body) });
	return { app, ctx, scope, call, post };
}

const client = { type: 'company', name: 'Beispiel AG', postalCode: '3000', city: 'Bern' };
const lines = [
	{ name: 'Konzept', quantity: 2, unit: 'hour', unitPrice: 15000, vatRate: 8.1 },
	{ name: 'Hosting', quantity: 1, unit: 'flat', unitPrice: 9900 }
];

describe('setup wizard', () => {
	it('reports progress without writing', async () => {
		const api = build();
		const before = await api.ctx.repos.organisations.findById(api.scope.organisationId);
		const res = await api.call('/organisation/setup');
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			progress: { items: { id: string; done: boolean }[]; autoShow: boolean };
			suggestions: Record<string, string>;
		};
		expect(body.progress.items.map((i) => i.id)).toEqual(['company', 'email', 'address', 'iban']);
		expect(body.progress.autoShow).toBe(true);
		expect(body.suggestions['terms']).toBeTruthy();
		expect(await api.ctx.repos.organisations.findById(api.scope.organisationId)).toEqual(before);
	});

	it('completes on POST only, once and idempotently', async () => {
		const api = build();
		expect((await api.call('/organisation/setup/complete')).status).not.toBe(200);
		const first = await api.post('/organisation/setup/complete', {});
		expect(first.status).toBe(200);
		const stamped = ((await first.json()) as { onboardingCompletedAt: string })
			.onboardingCompletedAt;
		expect(stamped).toBeTruthy();
		const again = await api.post('/organisation/setup/complete', {});
		expect(((await again.json()) as { onboardingCompletedAt: string }).onboardingCompletedAt).toBe(
			stamped
		);
		const setup = (await (await api.call('/organisation/setup')).json()) as {
			progress: { autoShow: boolean };
		};
		expect(setup.progress.autoShow).toBe(false);
	});

	it('serves the sample PDF and stores nothing', async () => {
		const api = build();
		const putsBefore = api.ctx.files.puts;
		const res = await api.call('/organisation/sample-pdf');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('application/pdf');
		expect(res.headers.get('cache-control')).toContain('no-store');
		expect(Buffer.from(new Uint8Array(await res.arrayBuffer()).slice(0, 5)).toString()).toBe(
			'%PDF-'
		);
		expect(api.ctx.files.puts).toBe(putsBefore);
	});
});

describe('analytics', () => {
	it('answers for a period and refuses a half one', async () => {
		const api = build();
		const res = await api.call('/reports/analytics?from=2026-01-01&to=2026-12-31');
		expect(res.status).toBe(200);
		const report = (await res.json()) as { unit: string; buckets: string[] };
		expect(report.unit).toBe('month');
		expect(report.buckets).toHaveLength(12);
		expect((await api.call('/reports/analytics?from=2026-01-01')).status).toBe(400);
		expect((await api.call('/reports/analytics')).status).toBe(200);
	});
});

describe('public endpoints', () => {
	it('GET /api/v1/health responds with { ok: true }', async () => {
		const res = await build({ authenticated: false }).call('/health');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ ok: true });
	});

	it('serves an OpenAPI 3.1 document listing every route', async () => {
		const res = await build({ authenticated: false }).call(OPENAPI_PATH);
		expect(res.status).toBe(200);
		const doc = (await res.json()) as {
			openapi: string;
			paths: Record<string, unknown>;
			components: { schemas: Record<string, unknown> };
		};
		expect(doc.openapi).toBe('3.1.0');
		expect(Object.keys(doc.paths)).toEqual(
			expect.arrayContaining([
				'/api/v1/health',
				'/api/v1/clients',
				'/api/v1/clients/{id}',
				'/api/v1/pipelines',
				'/api/v1/documents',
				'/api/v1/documents/{id}/finalize',
				'/api/v1/documents/{id}/payments',
				'/api/v1/payments/{id}',
				'/api/v1/documents/{id}/reminders'
			])
		);
		expect(Object.keys(doc.components.schemas)).toEqual(
			expect.arrayContaining(['Client', 'Document', 'Error'])
		);
	});

	it('rejects anonymous callers on business routes with 401', async () => {
		const res = await build({ authenticated: false }).call('/clients');
		expect(res.status).toBe(401);
		expect(await res.json()).toMatchObject({ code: 'unauthenticated' });
		// Only the exact public paths skip authentication.
		expect((await build({ authenticated: false }).call('/clients/health')).status).toBe(401);
	});

	it('GET /me returns the caller’s membership', async () => {
		const api = build();
		const res = await api.call('/me');
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ id: api.scope.memberId, role: 'owner' });
	});

	it('counts trashed rows', async () => {
		const api = build();
		const created = (await (await api.post('/clients', client)).json()) as { id: string };
		await api.call(`/clients/${created.id}`, { method: 'DELETE' });
		const res = await api.call('/trash/count');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ count: 1 });
	});

	it('lists and restores trashed rows', async () => {
		const api = build();
		const created = (await (await api.post('/clients', client)).json()) as { id: string };
		expect((await api.call(`/clients/${created.id}`, { method: 'DELETE' })).status).toBe(200);
		const trash = (await (await api.call('/trash')).json()) as { clients: { id: string }[] };
		expect(trash.clients.map((c) => c.id)).toEqual([created.id]);
		const restored = await api.post(`/trash/client/${created.id}/restore`, {});
		expect(restored.status).toBe(200);
		expect((await api.call('/trash')).status).toBe(200);
		expect(((await (await api.call('/trash')).json()) as { clients: unknown[] }).clients).toEqual(
			[]
		);
		expect((await api.post(`/trash/client/${created.id}/restore`, {})).status).toBe(404);
	});

	it('lists a deleted task and restores it', async () => {
		const api = build();
		const project = (await (await api.post('/projects', { name: 'P' })).json()) as { id: string };
		const task = (await (
			await api.post(`/projects/${project.id}/tasks`, { name: 'T' })
		).json()) as {
			id: string;
		};
		expect((await api.call(`/tasks/${task.id}`, { method: 'DELETE' })).status).toBe(200);
		const trash = (await (await api.call('/trash')).json()) as { tasks: { id: string }[] };
		expect(trash.tasks.map((t) => t.id)).toEqual([task.id]);
		expect((await api.post(`/trash/task/${task.id}/restore`, {})).status).toBe(200);
		expect(((await (await api.call('/trash')).json()) as { tasks: unknown[] }).tasks).toEqual([]);
	});

	it('sends feedback with a decoded image and rejects a bad one', async () => {
		const png = btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1));
		const api = build({
			feedback: { recipient: () => 'team@example.ch', senderEmail: () => 'anna@example.ch' }
		});
		const sent = await api.post('/feedback', {
			kind: 'idea',
			message: 'Bitte einen Knopf.',
			page: '/hilfe',
			images: [png]
		});
		expect(sent.status).toBe(201);
		expect(api.ctx.mail?.sent[0]?.attachments[0]?.mime).toBe('image/png');
		expect(api.ctx.mail?.sent[0]?.replyTo).toBe('anna@example.ch');
		const bad = await api.post('/feedback', { kind: 'idea', message: 'x', images: [btoa('nope')] });
		expect(bad.status).toBe(422);
		const empty = await api.post('/feedback', { kind: 'idea', message: '   ', images: [] });
		expect(empty.status).toBe(400);
	});

	it('e-mails a finalized document and logs it', async () => {
		const api = build();
		const created = (await (await api.post('/clients', client)).json()) as { id: string };
		const pipeline = (await (
			await api.post('/pipelines', { clientId: created.id, title: 'Mail' })
		).json()) as { id: string };
		const draft = (await (
			await api.post('/documents', { pipelineId: pipeline.id, type: 'invoice', lines })
		).json()) as { document: { id: string } };
		const refused = await api.post(`/documents/${draft.document.id}/send`, { to: 'k@example.ch' });
		expect(refused.status).toBe(422);
		expect((await api.post(`/documents/${draft.document.id}/finalize`, {})).status).toBe(200);
		const sent = await api.post(`/documents/${draft.document.id}/send`, { to: 'k@example.ch' });
		expect(sent.status).toBe(201);
		expect(await sent.json()).toMatchObject({
			kind: 'document',
			to: 'k@example.ch',
			status: 'sent'
		});
		const draftText = await api.call(`/documents/${draft.document.id}/send-draft`);
		expect(draftText.status).toBe(200);
		expect(await draftText.json()).toMatchObject({ subject: expect.stringContaining('Rechnung') });
		expect(api.ctx.mail?.sent).toHaveLength(1);
		const log = (await (
			await api.call(`/documents/${draft.document.id}/emails`)
		).json()) as unknown[];
		expect(log).toHaveLength(1);
	});

	it('uploads and serves the logo from raw bytes', async () => {
		const api = build();
		const png = new Uint8Array(
			Buffer.from(
				'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
				'base64'
			)
		);
		const put = await api.call('/organisation/logo', {
			method: 'PUT',
			headers: { 'content-type': 'application/octet-stream', 'x-file-name': 'logo.png' },
			body: png
		});
		expect(put.status).toBe(200);
		const get = await api.call('/organisation/logo');
		expect(get.status).toBe(200);
		expect(get.headers.get('content-type')).toBe('image/png');
		expect(new Uint8Array(await get.arrayBuffer())).toEqual(png);
		const bad = await api.call('/organisation/logo', {
			method: 'PUT',
			headers: { 'content-type': 'application/octet-stream' },
			body: new Uint8Array([1, 2, 3, 4])
		});
		expect(bad.status).toBe(400);
		expect((await api.call('/organisation/logo', { method: 'DELETE' })).status).toBe(200);
		expect((await api.call('/organisation/logo')).status).toBe(404);
	});

	it('adds timeline notes and follow-ups to a client', async () => {
		const api = build();
		const created = (await (await api.post('/clients', client)).json()) as { id: string };
		const note = await api.post(`/clients/${created.id}/activities`, {
			type: 'note',
			content: 'Hallo'
		});
		expect(note.status).toBe(201);
		const followUp = await api.post(`/clients/${created.id}/follow-ups`, {
			dueOn: '2026-04-01',
			description: 'Nachfassen'
		});
		expect(followUp.status).toBe(201);
		const { id } = (await followUp.json()) as { id: string };
		expect(((await (await api.call('/follow-ups')).json()) as unknown[]).length).toBe(1);
		expect(
			(
				await api.call(`/follow-ups/${id}`, {
					method: 'PATCH',
					body: JSON.stringify({ status: 'done' })
				})
			).status
		).toBe(200);
		expect(((await (await api.call('/follow-ups')).json()) as unknown[]).length).toBe(0);
		const activities = (await (await api.call(`/clients/${created.id}/activities`)).json()) as {
			type: string;
		}[];
		expect(activities.map((a) => a.type)).toEqual(['note']);
	});

	it('refuses mutations without the client header (cross-site protection)', async () => {
		const api = build();
		const res = await api.app.request(`${API_BASE_PATH}/clients`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(client)
		});
		expect(res.status).toBe(403);
		expect((await api.app.request(`${API_BASE_PATH}/clients`)).status).toBe(200);
	});

	it('filters pipelines by client and serves the detail with payments in two queries', async () => {
		const api = build();
		const a = (await (await api.post('/clients', client)).json()) as { id: string };
		const b = (await (await api.post('/clients', { ...client, name: 'Zweite AG' })).json()) as {
			id: string;
		};
		const pa = (await (await api.post('/pipelines', { clientId: a.id, title: 'A' })).json()) as {
			id: string;
		};
		await api.post('/pipelines', { clientId: b.id, title: 'B' });
		const onlyA = (await (await api.call(`/pipelines?clientId=${a.id}`)).json()) as {
			pipeline: { id: string };
		}[];
		expect(onlyA.map((p) => p.pipeline.id)).toEqual([pa.id]);

		const draft = (await (
			await api.post('/documents', { pipelineId: pa.id, type: 'invoice', lines })
		).json()) as { document: { id: string } };
		await api.post(`/documents/${draft.document.id}/finalize`, {});
		await api.post(`/documents/${draft.document.id}/payments`, {
			amount: 1000,
			paidOn: '2026-03-02'
		});
		const paymentsSpy = vi.spyOn(api.ctx.repos.payments, 'listByDocuments');
		const detail = (await (await api.call(`/pipelines/${pa.id}`)).json()) as {
			payments: unknown[];
			reminders: unknown[];
		};
		expect(detail.payments).toHaveLength(1);
		expect(paymentsSpy).toHaveBeenCalledTimes(1);
	});

	it('serves the lines of all live documents of a pipeline in one batched query', async () => {
		const api = build();
		const c = (await (await api.post('/clients', client)).json()) as { id: string };
		const p = (await (await api.post('/pipelines', { clientId: c.id, title: 'P' })).json()) as {
			id: string;
		};
		const create = async (body: object) =>
			(
				(await (await api.post('/documents', { pipelineId: p.id, ...body })).json()) as {
					document: { id: string };
				}
			).document.id;
		const invoice = await create({ type: 'invoice', lines });
		const delivery = await create({
			type: 'delivery_note',
			lines: [{ name: 'Lieferung', quantity: 3, unit: 'piece' }]
		});
		const trashed = await create({ type: 'offer', lines });
		await api.call(`/documents/${trashed}`, { method: 'DELETE' });

		const batched = vi.spyOn(api.ctx.repos.documentLines, 'listByDocuments');
		const single = vi.spyOn(api.ctx.repos.documentLines, 'listByDocument');
		const detail = (await (await api.call(`/pipelines/${p.id}`)).json()) as {
			lines: { documentId: string; position: number; name: string; unitPrice: number | null }[];
		};

		expect(batched).toHaveBeenCalledTimes(1);
		expect(single).not.toHaveBeenCalled();
		expect(
			detail.lines.filter((l) => l.documentId === invoice).map((l) => [l.position, l.name])
		).toEqual([
			[1, 'Konzept'],
			[2, 'Hosting']
		]);
		const deliveryLines = detail.lines.filter((l) => l.documentId === delivery);
		expect(deliveryLines.map((l) => l.unitPrice)).toEqual([null]);
		expect(detail.lines.some((l) => l.documentId === trashed)).toBe(false);
	});

	it('serves stored files by their bytes, never by a stored mime', async () => {
		const api = build();
		const file = await api.ctx.files.put(api.scope, {
			kind: 'logo',
			bytes: new TextEncoder().encode('<svg onload="alert(1)"></svg>'),
			mime: 'image/svg+xml',
			name: 'evil.svg'
		});
		const org = await api.ctx.repos.organisations.findById(api.scope.organisationId);
		await api.ctx.repos.organisations.update({ ...org!, logoFileId: file.id });
		const res = await api.call('/organisation/logo');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('application/octet-stream');
		expect(res.headers.get('content-disposition')).toContain('attachment');
		expect(res.headers.get('x-content-type-options')).toBe('nosniff');
	});

	it('never leaks database details in 500 bodies', async () => {
		const api = build();
		api.ctx.repos.clients.list = async () => {
			throw new Error('documents: new row violates row-level security policy "x"');
		};
		const body = (await (await api.call('/clients')).json()) as { message: string };
		expect(body.message).toBe('Unexpected error');
	});

	it('answers unknown routes and thrown errors as JSON', async () => {
		const api = build();
		const missing = await api.call('/nope');
		expect(missing.status).toBe(404);
		expect(await missing.json()).toMatchObject({ code: 'not_found' });

		const boom = Object.assign(new Error('clients: duplicate key value'), {
			pgError: { code: '23505', message: 'duplicate key value' }
		});
		api.ctx.repos.clients.list = async () => {
			throw boom;
		};
		const conflict = await api.call('/clients');
		expect(conflict.status).toBe(409);
		expect(await conflict.json()).toMatchObject({ code: 'conflict' });

		api.ctx.repos.clients.list = async () => {
			throw new Error('connection reset');
		};
		const internal = await api.call('/clients');
		expect(internal.status).toBe(500);
		expect(await internal.json()).toMatchObject({ code: 'internal' });
	});
});

describe('clients and pipelines', () => {
	it('creates, lists and reads clients', async () => {
		const api = build();
		const created = await api.post('/clients', client);
		expect(created.status).toBe(201);
		const body = (await created.json()) as { id: string; companyName: string };
		expect(body.companyName).toBe('Beispiel AG');

		const list = await api.call('/clients');
		expect((await list.json()) as unknown[]).toHaveLength(1);
		expect((await api.call(`/clients/${body.id}`)).status).toBe(200);
		expect((await api.call('/clients/00000000-0000-7000-8000-00000000ffff')).status).toBe(404);
	});

	it('validates input and reports zod issues', async () => {
		const api = build();
		const res = await api.post('/clients', { type: 'company', name: '' });
		expect(res.status).toBe(400);
		const body = (await res.json()) as { code: string; details: { issues: unknown[] } };
		expect(body.code).toBe('validation');
		expect(body.details.issues.length).toBeGreaterThan(0);
	});
});

describe('document flow over HTTP', () => {
	async function pipelineFor(api: ReturnType<typeof build>) {
		const c = (await (await api.post('/clients', client)).json()) as { id: string };
		const p = await api.post('/pipelines', { clientId: c.id, title: 'Relaunch' });
		expect(p.status).toBe(201);
		return (await p.json()) as { id: string };
	}

	it('creates a draft, edits it, finalizes it, records a payment and lists it', async () => {
		const api = build();
		const pipeline = await pipelineFor(api);

		const created = await api.post('/documents', {
			pipelineId: pipeline.id,
			type: 'invoice',
			lines
		});
		expect(created.status).toBe(201);
		const draft = (await created.json()) as {
			document: { id: string; total: number; status: string };
		};
		expect(draft.document.status).toBe('draft');
		expect(draft.document.total).toBe(39900);

		const patched = await api.call(`/documents/${draft.document.id}`, {
			method: 'PATCH',
			body: JSON.stringify({ discountPct: 10 })
		});
		expect(patched.status).toBe(200);
		expect(((await patched.json()) as { document: { total: number } }).document.total).toBe(35910);

		const finalized = await api.post(`/documents/${draft.document.id}/finalize`, {});
		expect(finalized.status).toBe(200);
		const invoice = (await finalized.json()) as {
			number: string;
			status: string;
			qrReferenceType: string;
		};
		expect(invoice.number).toBe('INV-2026-001');
		expect(invoice.status).toBe('sent');
		expect(invoice.qrReferenceType).toBe('QRR');

		const immutable = await api.call(`/documents/${draft.document.id}`, {
			method: 'PATCH',
			body: JSON.stringify({ notes: 'x' })
		});
		expect(immutable.status).toBe(409);

		const payment = await api.post(`/documents/${draft.document.id}/payments`, {
			amount: 35910,
			paidOn: '2026-03-05',
			method: 'twint'
		});
		expect(payment.status).toBe(201);
		expect(((await payment.json()) as { invoice: { status: string } }).invoice.status).toBe('paid');

		const list = await api.call(`/documents/${draft.document.id}/payments`);
		expect(((await list.json()) as unknown[]).length).toBe(1);

		const pipelineView = (await (await api.call(`/pipelines/${pipeline.id}`)).json()) as {
			pipeline: { status: string };
			documents: unknown[];
		};
		expect(pipelineView.pipeline.status).toBe('completed');
		expect(pipelineView.documents).toHaveLength(1);
	});

	it('maps domain errors to statuses: 422 for preconditions, 409 for transitions', async () => {
		const api = build();
		const pipeline = await pipelineFor(api);
		const empty = (await (
			await api.post('/documents', { pipelineId: pipeline.id, type: 'offer', lines: [] })
		).json()) as { document: { id: string } };
		expect((await api.post(`/documents/${empty.document.id}/finalize`, {})).status).toBe(422);
		expect((await api.post(`/documents/${empty.document.id}/accept`, {})).status).toBe(409);
		expect(
			(await api.post('/documents/00000000-0000-7000-8000-00000000ffff/finalize', {})).status
		).toBe(404);
	});

	it('derives an invoice from a finalized offer and a credit note from the invoice', async () => {
		const api = build();
		const pipeline = await pipelineFor(api);
		const offer = (await (
			await api.post('/documents', { pipelineId: pipeline.id, type: 'offer', lines })
		).json()) as { document: { id: string } };
		expect(
			(await api.post(`/documents/${offer.document.id}/derive`, { type: 'delivery_note' })).status
		).toBe(422);
		await api.post(`/documents/${offer.document.id}/finalize`, {});
		const derived = await api.post(`/documents/${offer.document.id}/derive`, { type: 'invoice' });
		expect(derived.status).toBe(201);
		const invoice = (await derived.json()) as {
			document: { id: string; sourceDocumentId: string };
		};
		expect(invoice.document.sourceDocumentId).toBe(offer.document.id);
		await api.post(`/documents/${invoice.document.id}/finalize`, {});
		const credit = await api.post(`/documents/${invoice.document.id}/credit-note`, {});
		expect(credit.status).toBe(201);
		expect(((await credit.json()) as { document: { type: string } }).document.type).toBe(
			'credit_note'
		);
	});
});

describe('changing a Vorgang over HTTP', () => {
	async function vorgang() {
		const api = build();
		const owner = (await (await api.post('/clients', client)).json()) as { id: string };
		const pipeline = (await (
			await api.post('/pipelines', { clientId: owner.id, title: 'Job' })
		).json()) as { id: string };
		const draft = (await (
			await api.post('/documents', { pipelineId: pipeline.id, type: 'offer', lines })
		).json()) as { document: { id: string } };
		const other = (await (await api.post('/clients', { ...client, name: 'Andere AG' })).json()) as {
			id: string;
		};
		const patch = (body: unknown) =>
			api.call(`/pipelines/${pipeline.id}`, { method: 'PATCH', body: JSON.stringify(body) });
		return { api, pipeline, draft, other, patch };
	}

	it('renames a Vorgang and moves it to another client', async () => {
		const { other, patch } = await vorgang();
		const res = await patch({ title: 'Neu', clientId: other.id });
		expect(res.status).toBe(200);
		expect(await res.json()).toMatchObject({ title: 'Neu', clientId: other.id });
	});

	it('explains why the client is fixed after finalizing', async () => {
		const { api, draft, other, patch } = await vorgang();
		await api.post(`/documents/${draft.document.id}/finalize`, {});
		const res = await patch({ clientId: other.id });
		expect(res.status).toBe(422);
		expect(await res.json()).toMatchObject({
			details: { hint: expect.stringContaining('finalisiert') }
		});
		expect((await patch({ title: 'Trotzdem' })).status).toBe(200);
	});

	it('trashes a Vorgang of drafts, and refuses one with a finalized document', async () => {
		const open = await vorgang();
		const deleted = await open.api.call(`/pipelines/${open.pipeline.id}`, { method: 'DELETE' });
		expect(deleted.status).toBe(200);
		expect((await open.api.call(`/pipelines/${open.pipeline.id}`)).status).toBe(404);

		const final = await vorgang();
		await final.api.post(`/documents/${final.draft.document.id}/finalize`, {});
		const refused = await final.api.call(`/pipelines/${final.pipeline.id}`, { method: 'DELETE' });
		expect(refused.status).toBe(422);
	});

	it('copies an invoice into an offer', async () => {
		const { api, pipeline } = await vorgang();
		const invoice = (await (
			await api.post('/documents', { pipelineId: pipeline.id, type: 'invoice', lines })
		).json()) as { document: { id: string } };
		const res = await api.post(`/documents/${invoice.document.id}/derive`, { type: 'offer' });
		expect(res.status).toBe(201);
		expect(await res.json()).toMatchObject({ document: { type: 'offer' } });
	});
});

describe('master data, time and expenses over HTTP', () => {
	it('reads and updates the organisation and its sequences', async () => {
		const api = build();
		const view = (await (await api.call('/organisation')).json()) as {
			organisation: { name: string };
			numberSequences: { id: string; documentType: string }[];
		};
		expect(view.organisation.name).toBe('Studio Muster');
		expect(view.numberSequences).toHaveLength(4);
		const patched = await api.call('/organisation', {
			method: 'PATCH',
			body: JSON.stringify({ name: 'Neu', roundTotalTo5: false })
		});
		expect(patched.status).toBe(200);
		const seq = view.numberSequences.find((s) => s.documentType === 'invoice')!;
		const updatedSeq = await api.call(`/organisation/number-sequences/${seq.id}`, {
			method: 'PATCH',
			body: JSON.stringify({ prefix: 'RE-', yearly: true })
		});
		expect(((await updatedSeq.json()) as { prefix: string; year: number }).prefix).toBe('RE-');
		const template = await api.call('/text-templates', {
			method: 'PUT',
			body: JSON.stringify({ kind: 'terms', body: 'Zahlbar innert 30 Tagen.' })
		});
		expect(template.status).toBe(200);
		expect(((await (await api.call('/text-templates')).json()) as unknown[]).length).toBe(1);
	});

	it('manages contacts and catalog items', async () => {
		const api = build();
		const c = (await (await api.post('/clients', client)).json()) as { id: string };
		const contact = await api.post(`/clients/${c.id}/contacts`, {
			firstName: 'Lea',
			lastName: 'Keller'
		});
		expect(contact.status).toBe(201);
		expect(((await contact.json()) as { isPrimary: boolean }).isPrimary).toBe(true);
		const item = await api.post('/catalog-items', {
			name: 'Beratung',
			type: 'service',
			unit: 'hour',
			unitPrice: 15000,
			vatRate: 8.1
		});
		expect(item.status).toBe(201);
		const list = await api.call('/catalog-items');
		expect(((await list.json()) as unknown[]).length).toBe(1);
		const activities = await api.call(`/clients/${c.id}/activities`);
		expect(activities.status).toBe(200);
	});

	it('answers the yearly time statistics and writes nothing', async () => {
		const api = build();
		const project = (await (
			await api.post('/projects', { name: 'Relaunch', hourlyRate: 12000 })
		).json()) as { id: string };
		await api.post('/time-entries', {
			projectId: project.id,
			date: '2026-04-02',
			durationMinutes: 30
		});

		const res = await api.call('/time-statistics/2026');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({
			year: 2026,
			rows: [{ projectId: project.id, month: 4, minutes: 30, value: 6000, entryCount: 1 }]
		});
		expect((await api.call('/time-statistics/1999')).status).toBe(400);
	});

	it('tracks time, runs the timer and bills entries onto a draft', async () => {
		const api = build();
		const c = (await (await api.post('/clients', client)).json()) as { id: string };
		const project = (await (
			await api.post('/projects', { name: 'Relaunch', clientId: c.id, hourlyRate: 15000 })
		).json()) as { id: string };
		const entry = await api.post('/time-entries', {
			projectId: project.id,
			date: '2026-02-10',
			startTime: '09:00',
			endTime: '10:30'
		});
		expect(entry.status).toBe(201);
		const entryBody = (await entry.json()) as { id: string; durationMinutes: number };
		expect(entryBody.durationMinutes).toBe(90);

		expect((await api.post('/timer/start', { projectId: project.id })).status).toBe(201);
		expect((await api.post('/timer/start', { projectId: project.id })).status).toBe(409);
		expect((await api.post('/timer/stop', {})).status).toBe(201);
		expect(((await (await api.call('/timer')).json()) as { timer: unknown }).timer).toBeNull();

		const timerTask = (await (
			await api.post(`/projects/${project.id}/tasks`, { name: 'Konzept' })
		).json()) as { id: string };
		const continued = await api.post(`/time-entries/${entryBody.id}/continue`, {});
		expect(continued.status).toBe(201);
		const edit = await api.call('/timer', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ taskId: timerTask.id, description: 'Weiter' })
		});
		expect(edit.status).toBe(200);
		const running = (await (await api.call('/timer')).json()) as {
			timer: { description: string };
			project: { name: string };
			task: { name: string };
		};
		expect(running.timer.description).toBe('Weiter');
		expect(running.project.name).toBe('Relaunch');
		expect(running.task.name).toBe('Konzept');
		const stopped = await api.post('/timer/stop', { isBillable: false });
		expect(((await stopped.json()) as { isBillable: boolean }).isBillable).toBe(false);

		const pipeline = (await (
			await api.post('/pipelines', { clientId: c.id, title: 'Job' })
		).json()) as { id: string };
		const draft = (await (
			await api.post('/documents', { pipelineId: pipeline.id, type: 'invoice', lines: [] })
		).json()) as { document: { id: string } };
		const billed = await api.post(`/documents/${draft.document.id}/time-entries`, {
			entryIds: [entryBody.id],
			grouping: 'single'
		});
		expect(billed.status).toBe(200);
		expect(
			((await billed.json()) as { lines: { quantity: number; lineTotal: number }[] }).lines[0]
		).toMatchObject({ quantity: 1.5, lineTotal: 22500 });
		expect(
			(
				await api.call(`/time-entries/${entryBody.id}`, {
					method: 'PATCH',
					body: JSON.stringify({ durationMinutes: 10 })
				})
			).status
		).toBe(409);

		const pdf = await api.call(`/documents/${draft.document.id}/pdf`);
		expect(pdf.status).toBe(200);
		expect(pdf.headers.get('content-type')).toContain('application/pdf');
		expect((await pdf.arrayBuffer()).byteLength).toBeGreaterThan(1000);

		// A draft that bills tracked time is refused until its time lines are gone (decision 44).
		expect((await api.call(`/documents/${draft.document.id}`, { method: 'DELETE' })).status).toBe(
			422
		);
		expect(
			(
				await api.call(`/documents/${draft.document.id}`, {
					method: 'PATCH',
					body: JSON.stringify({ lines: [] })
				})
			).status
		).toBe(200);
		expect((await api.call(`/documents/${draft.document.id}`, { method: 'DELETE' })).status).toBe(
			200
		);
		const listed = (await (await api.call('/documents')).json()) as unknown[];
		expect(listed).toHaveLength(0);
		const pipelines = (await (await api.call('/pipelines')).json()) as unknown[];
		expect(pipelines).toHaveLength(1);
	});

	it('generates recurring copies through the sweep, never on read', async () => {
		const api = build();
		const created = await api.post('/expenses', {
			category: 'office',
			vendor: 'Miete',
			description: 'Büro',
			amount: 80000,
			date: '2025-12-31',
			isRecurring: true,
			recurrenceInterval: 'monthly'
		});
		expect(created.status).toBe(201);
		// Reading never writes: copies appear only after the explicit sweep.
		const before = (await (await api.call('/expenses')).json()) as unknown[];
		expect(before).toHaveLength(1);
		const swept = await api.post('/maintenance/sweep', {});
		expect(swept.status).toBe(200);
		expect(await swept.json()).toEqual({ expensesCreated: 2, offersExpired: 0 });
		const list = (await (await api.call('/expenses')).json()) as { date: string }[];
		expect(list.map((e) => e.date)).toEqual(['2026-02-28', '2026-01-31', '2025-12-31']);
		const filtered = (await (
			await api.call('/expenses?from=2026-02-01&to=2026-02-28')
		).json()) as unknown[];
		expect(filtered).toHaveLength(1);
	});
});

describe('expense overview and search over HTTP', () => {
	const input = (over: Record<string, unknown>) => ({
		category: 'office',
		vendor: 'Miete',
		description: 'Büro',
		amount: 80000,
		date: '2025-12-31',
		...over
	});

	it('returns the year and the templates without writing', async () => {
		const api = build();
		await api.post('/expenses', input({ isRecurring: true, recurrenceInterval: 'monthly' }));
		await api.post('/expenses', input({ vendor: 'Digitec', date: '2025-05-02', amount: 1500 }));
		const response = await api.call('/expenses/overview?year=2025');
		expect(response.status).toBe(200);
		const overview = (await response.json()) as {
			year: number;
			months: { month: number; oneTime: { total: number } }[];
			templates: { nextDue: string | null }[];
			monthlyRecurring: number;
		};
		expect(overview.year).toBe(2025);
		expect(overview.months[4]?.oneTime.total).toBe(1500);
		expect(overview.templates).toHaveLength(1);
		expect(overview.monthlyRecurring).toBe(80000);
		const list = (await (await api.call('/expenses')).json()) as unknown[];
		expect(list).toHaveLength(2);
	});

	it('refuses a year that makes no sense', async () => {
		expect((await build().call('/expenses/overview?year=abc')).status).toBe(400);
	});

	it('searches across months with q', async () => {
		const api = build();
		await api.post('/expenses', input({ vendor: 'Digitec', date: '2024-05-02' }));
		await api.post('/expenses', input({ vendor: 'Migros', date: '2026-01-02' }));
		const found = (await (await api.call('/expenses?q=digi')).json()) as { vendor: string }[];
		expect(found.map((e) => e.vendor)).toEqual(['Digitec']);
	});
});

describe('import preview over HTTP', () => {
	const csv = 'type,name,postalCode,city\ncompany,Neu AG,3000,Bern\ncompany,,3000,Bern\n';

	it('reports each row and creates nothing', async () => {
		const api = build();
		const res = await api.post('/imports/preview', { kind: 'clients', csv });
		expect(res.status).toBe(200);
		const body = (await res.json()) as {
			rowCount: number;
			rows: { status: string; errors: { column: string }[]; input: unknown }[];
		};
		expect(body.rowCount).toBe(2);
		expect(body.rows.map((r) => r.status)).toEqual(['ok', 'error']);
		expect(body.rows[1]?.errors[0]?.column).toBe('name');
		expect(await (await api.call('/clients')).json()).toEqual([]);
	});

	it('produces bodies the create endpoint accepts', async () => {
		const api = build();
		const res = await api.post('/imports/preview', { kind: 'clients', csv });
		const body = (await res.json()) as { rows: { input: unknown }[] };
		expect((await api.post('/clients', body.rows[0]?.input)).status).toBe(201);
	});

	it('produces bodies every create endpoint accepts', async () => {
		const api = build();
		const preview = async (kind: string, file: string) => {
			const res = await api.post('/imports/preview', { kind, csv: file });
			return ((await res.json()) as { rows: { status: string; input: object }[] }).rows;
		};
		const [item] = await preview(
			'items',
			'name,description,type,unit,unitPrice,vatRate,sku,isActive\nBeratung,,service,hour,150.50,8.1,B-1,true\n'
		);
		expect(item?.status).toBe('ok');
		const created = await api.post('/catalog-items', item?.input);
		expect(created.status).toBe(201);
		expect(((await created.json()) as { unitPrice: number }).unitPrice).toBe(15050);

		const [expense] = await preview(
			'expenses',
			'date,vendor,description,category,amount,vatAmount,isRecurring,recurrenceInterval\n2026-01-15,Büro Pro,Papier,office,125.50,9.75,false,\n'
		);
		expect((await api.post('/expenses', expense?.input)).status).toBe(201);

		const project = (await (await api.post('/projects', { name: 'Web' })).json()) as { id: string };
		const [entry] = await preview(
			'time',
			'Group,Task,Start Date,End Date,Duration,Notes\nWeb,Konzept,2026-02-21 09:00:00,2026-02-21 10:30:00,1h 30m 0s,\n'
		);
		const booked = await api.post('/time-entries', { ...entry?.input, projectId: project.id });
		expect(booked.status).toBe(201);
		expect(((await booked.json()) as { durationMinutes: number }).durationMinutes).toBe(90);
	});

	it('answers a file problem with 200 and a message', async () => {
		const res = await build().post('/imports/preview', { kind: 'clients', csv: 'name\nX\n' });
		expect(res.status).toBe(200);
		expect(((await res.json()) as { fileError: string }).fileError).toContain('Spalten');
	});

	it('refuses an unknown kind and a request without the client header', async () => {
		const api = build();
		expect((await api.post('/imports/preview', { kind: 'other', csv })).status).toBe(400);
		const res = await api.app.request(`${API_BASE_PATH}/imports/preview`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ kind: 'clients', csv })
		});
		expect(res.status).toBe(403);
	});
});

describe('year-end statement over HTTP', () => {
	it('delivers the PDF as a download without storing anything', async () => {
		const api = build();
		const res = await api.call('/reports/financial-statement/2026/pdf');
		expect(res.status).toBe(200);
		expect(res.headers.get('content-type')).toBe('application/pdf');
		expect(res.headers.get('content-disposition')).toContain('Jahresabschluss-2026.pdf');
		expect(res.headers.get('cache-control')).toBe('private, no-store');
		expect(
			Buffer.from(await res.arrayBuffer())
				.subarray(0, 4)
				.toString()
		).toBe('%PDF');
		expect(api.ctx.files.files.size).toBe(0);
	});

	it('refuses a year outside the supported range', async () => {
		const res = await build().call('/reports/financial-statement/1999/pdf');
		expect(res.status).toBe(400);
	});

	it('lists the years with data', async () => {
		const res = await build().call('/reports/financial-statement/years');
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ years: [2026] });
	});
});
