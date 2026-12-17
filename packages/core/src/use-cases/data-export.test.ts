import { describe, expect, it, vi } from 'vitest';
import type { Uuid } from '../shared/ids';
import { isoDate, toIsoDateTime } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import { seedOrganisation, testClientInput, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { createPipeline, deletePipeline } from './pipelines';
import { createDocument } from './documents/create-document';
import { finalizeDocument } from './documents/finalize-document';
import { recordPayment } from './documents/payments';
import { createExpense } from './expenses';
import { createProject, createTask, createTimeEntry } from './time';
import { exportDocuments, exportSection, exportTimeFile, EXPORT_PAGE_SIZE } from './data-export';

const scope = testScope();
const otherScope = {
	organisationId: '00000000-0000-7000-8000-0000000000a2' as Uuid,
	memberId: '00000000-0000-7000-8000-0000000000b2' as Uuid
};

const line = {
	name: 'Beratung',
	quantity: 1,
	unit: 'hour',
	unitPrice: rappen(10000),
	vatRate: 8.1
};

async function setup() {
	const ctx = testContext({ clock: fixedClock('2026-11-09T10:00:00Z') });
	seedOrganisation(ctx);
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const pipeline = unwrap(
		await createPipeline(ctx, scope, { clientId: client.id, title: 'Website' })
	);
	const make = async (type: 'offer' | 'invoice' | 'delivery_note', issueDate: string) =>
		unwrap(
			await createDocument(ctx, scope, {
				pipelineId: pipeline.id,
				type,
				issueDate: isoDate(issueDate),
				lines: [line]
			} as never)
		).document;
	return { ctx, client, pipeline, make };
}

describe('exportDocuments', () => {
	it('returns documents with client, title, lines, and only live payments', async () => {
		const { ctx, make, pipeline, client } = await setup();
		const invoice = await make('invoice', '2026-03-01');
		unwrap(await finalizeDocument(ctx, scope, { documentId: invoice.id }));
		unwrap(
			await recordPayment(ctx, scope, {
				documentId: invoice.id,
				amount: rappen(5000),
				paidOn: isoDate('2026-03-05')
			} as never)
		);
		const [payment] = await ctx.repos.payments.listByDocument(scope, invoice.id);
		await ctx.repos.payments.insert(scope, {
			...payment!,
			id: '00000000-0000-7000-8000-0000000000f1' as Uuid,
			amount: rappen(100),
			deletedAt: payment!.createdAt
		});

		const result = unwrap(await exportDocuments(ctx, scope, { page: 0 }));
		expect(result.total).toBe(1);
		expect(result.nextPage).toBeNull();
		expect(result.pipelines.map((p) => p.id)).toEqual([pipeline.id]);
		const [entry] = result.documents;
		expect(entry?.document.id).toBe(invoice.id);
		expect(entry?.pipelineTitle).toBe('Website');
		expect(entry?.clientName).toBe(client.name);
		expect(entry?.lines).toHaveLength(1);
		expect(entry?.payments.map((p) => p.amount)).toEqual([5000]);
	});

	it('filters by type and by issue date, inclusive', async () => {
		const { ctx, make } = await setup();
		await make('offer', '2026-01-31');
		const inside = await make('invoice', '2026-02-01');
		const last = await make('offer', '2026-02-28');
		await make('invoice', '2026-03-01');

		const byRange = unwrap(
			await exportDocuments(ctx, scope, {
				page: 0,
				from: isoDate('2026-02-01'),
				to: isoDate('2026-02-28')
			})
		);
		expect(byRange.documents.map((d) => d.document.id).sort()).toEqual([inside.id, last.id].sort());

		const byType = unwrap(await exportDocuments(ctx, scope, { page: 0, types: ['offer'] }));
		expect(byType.total).toBe(2);
		expect(byType.documents.every((d) => d.document.type === 'offer')).toBe(true);
	});

	it('pages in a stable order and reads lines and payments in batches', async () => {
		const { ctx, make } = await setup();
		for (let i = 0; i < EXPORT_PAGE_SIZE + 3; i += 1) await make('offer', '2026-02-01');
		const lineBatch = vi.spyOn(ctx.repos.documentLines, 'listByDocuments');
		const linePerRow = vi.spyOn(ctx.repos.documentLines, 'listByDocument');
		const paymentPerRow = vi.spyOn(ctx.repos.payments, 'listByDocument');

		const first = unwrap(await exportDocuments(ctx, scope, { page: 0 }));
		expect(first.documents).toHaveLength(EXPORT_PAGE_SIZE);
		expect(first.nextPage).toBe(1);
		const second = unwrap(await exportDocuments(ctx, scope, { page: 1 }));
		expect(second.documents).toHaveLength(3);
		expect(second.nextPage).toBeNull();
		const ids = [...first.documents, ...second.documents].map((d) => d.document.id);
		expect(new Set(ids).size).toBe(EXPORT_PAGE_SIZE + 3);

		expect(lineBatch).toHaveBeenCalledTimes(2);
		expect(linePerRow).not.toHaveBeenCalled();
		expect(paymentPerRow).not.toHaveBeenCalled();
	});

	it('stays under the 4.5 MB response limit with texts at their maximum', async () => {
		const { ctx, pipeline } = await setup();
		// Quotes are the worst case of Tiptap JSON: each one is escaped to two bytes.
		const full = '"'.repeat(50_000);
		for (let i = 0; i < EXPORT_PAGE_SIZE; i += 1) {
			unwrap(
				await createDocument(ctx, scope, {
					pipelineId: pipeline.id,
					type: 'offer',
					lines: [line],
					intro: full,
					notes: full,
					terms: full
				} as never)
			);
		}
		const page = unwrap(await exportDocuments(ctx, scope, { page: 0 }));
		expect(page.documents).toHaveLength(EXPORT_PAGE_SIZE);
		expect(new TextEncoder().encode(JSON.stringify(page)).length).toBeLessThan(4_500_000);
	});

	it('never shows another organisation', async () => {
		const { ctx, make } = await setup();
		await make('offer', '2026-02-01');
		const result = unwrap(await exportDocuments(ctx, otherScope, { page: 0 }));
		expect(result.total).toBe(0);
	});
});

describe('exportSection', () => {
	it('collects the master data in single queries, without per-client reads', async () => {
		const { ctx, client } = await setup();
		const perClient = vi.spyOn(ctx.repos.contactPersons, 'listByClient');
		const master = unwrap(await exportSection(ctx, scope, 'master'));
		if (master.section !== 'master') throw new Error('wrong section');
		expect(master.organisation.id).toBe(scope.organisationId);
		expect(master.members).toHaveLength(1);
		expect(master.numberSequences).toHaveLength(4);
		expect(master.clients.map((c) => c.id)).toEqual([client.id]);
		expect(perClient).not.toHaveBeenCalled();
	});

	it('returns the live Vorgänge, also those without a document, and not the trashed', async () => {
		const { ctx, client, pipeline } = await setup();
		const archived = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Archiviert' })
		);
		await ctx.repos.pipelines.update(scope, {
			...archived,
			archivedAt: toIsoDateTime(ctx.clock.now())
		});
		const trashed = unwrap(await createPipeline(ctx, scope, { clientId: client.id, title: 'Weg' }));
		unwrap(await deletePipeline(ctx, scope, { pipelineId: trashed.id }));

		const master = unwrap(await exportSection(ctx, scope, 'master'));
		if (master.section !== 'master') throw new Error('wrong section');
		expect(master.pipelines.map((p) => p.id).sort()).toEqual([pipeline.id, archived.id].sort());
	});

	it('returns all time entries of all years and all expenses', async () => {
		const { ctx } = await setup();
		const project = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'Konzept' }));
		for (const date of ['2021-03-01', '2026-11-01']) {
			unwrap(
				await createTimeEntry(ctx, scope, {
					projectId: project.id,
					taskId: task.id,
					date: isoDate(date),
					durationMinutes: 30
				})
			);
		}
		unwrap(
			await createExpense(ctx, scope, {
				date: isoDate('2020-05-01'),
				vendor: 'Post',
				description: 'Porto',
				category: 'office',
				amount: rappen(500),
				isRecurring: false
			} as never)
		);

		const time = unwrap(await exportSection(ctx, scope, 'time'));
		if (time.section !== 'time') throw new Error('wrong section');
		expect(time.projects).toHaveLength(1);
		expect(time.tasks).toHaveLength(1);
		expect(time.timeEntries).toHaveLength(2);

		const expenses = unwrap(await exportSection(ctx, scope, 'expenses'));
		if (expenses.section !== 'expenses') throw new Error('wrong section');
		expect(expenses.expenses).toHaveLength(1);
	});

	it('does not write anything', async () => {
		const { ctx } = await setup();
		const before = JSON.stringify(await ctx.repos.clients.list(scope));
		unwrap(await exportSection(ctx, scope, 'master'));
		unwrap(await exportDocuments(ctx, scope, { page: 0 }));
		expect(JSON.stringify(await ctx.repos.clients.list(scope))).toBe(before);
	});
});

describe('exportTimeFile', () => {
	async function withEntries() {
		const { ctx } = await setup();
		const a = unwrap(await createProject(ctx, scope, { name: 'Website' }));
		const b = unwrap(await createProject(ctx, scope, { name: 'Shop' }));
		const task = unwrap(await createTask(ctx, scope, { projectId: a.id, name: 'Konzept' }));
		const add = async (projectId: Uuid, date: string, isBillable: boolean, taskId?: Uuid) =>
			unwrap(
				await createTimeEntry(ctx, scope, {
					projectId,
					...(taskId ? { taskId } : {}),
					date: isoDate(date),
					startTime: '09:00',
					endTime: '10:00',
					isBillable
				})
			);
		await add(a.id, '2026-01-10', true, task.id);
		await add(a.id, '2026-02-10', false, task.id);
		await add(b.id, '2026-02-11', true);
		return { ctx, a, b };
	}
	const recordCount = (file: { tasks: Record<string, { records: unknown[] }> }) =>
		Object.values(file.tasks).reduce((sum, t) => sum + t.records.length, 0);

	it('exports the whole history by default', async () => {
		const { ctx } = await withEntries();
		expect(recordCount(unwrap(await exportTimeFile(ctx, scope, {})))).toBe(3);
	});

	it('filters by period, project and billable', async () => {
		const { ctx, a } = await withEntries();
		const inFebruary = unwrap(
			await exportTimeFile(ctx, scope, {
				from: isoDate('2026-02-01'),
				to: isoDate('2026-02-28')
			})
		);
		expect(recordCount(inFebruary)).toBe(2);
		const oneProject = unwrap(await exportTimeFile(ctx, scope, { projectId: a.id }));
		expect(Object.values(oneProject.groups).map((g) => g.title)).toEqual(['Website']);
		expect(recordCount(oneProject)).toBe(2);
		const billable = unwrap(await exportTimeFile(ctx, scope, { billableOnly: true }));
		expect(recordCount(billable)).toBe(2);
	});
});
