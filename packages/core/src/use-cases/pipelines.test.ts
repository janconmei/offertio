import { describe, expect, it, vi } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import {
	seedOrganisation,
	testClientInput,
	testOrganisation,
	testScope
} from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { deleteClient } from './master-data';
import { createDocument } from './documents/create-document';
import { addTimeEntriesToDraft } from './documents/bill-time';
import { finalizeDocument } from './documents/finalize-document';
import { createProject, createTimeEntry } from './time';
import { createPipeline, deletePipeline, updatePipeline } from './pipelines';
import { updateDraftDocument } from './documents/update-draft-document';
import { listTrash, restoreFromTrash } from './trash';

const scope = testScope();
const line = { name: 'Arbeit', quantity: 1, unit: 'flat' as const, unitPrice: rappen(10000) };

async function setup() {
	const ctx = testContext();
	seedOrganisation(ctx, testOrganisation());
	const client = unwrap(await createClient(ctx, scope, testClientInput()));
	const other = unwrap(await createClient(ctx, scope, testClientInput({ name: 'Andere AG' })));
	const pipeline = unwrap(await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' }));
	const draft = (type: 'offer' | 'invoice' = 'offer') =>
		createDocument(ctx, scope, { pipelineId: pipeline.id, type, lines: [line] }).then(unwrap);
	return { ctx, client, other, pipeline, draft };
}

async function billedDraft(s: Awaited<ReturnType<typeof setup>>, projectClientId: string | null) {
	const { ctx } = s;
	const project = unwrap(
		await createProject(ctx, scope, {
			name: 'Projekt',
			hourlyRate: rappen(15000),
			...(projectClientId ? { clientId: projectClientId as never } : {})
		})
	);
	const entry = unwrap(
		await createTimeEntry(ctx, scope, {
			projectId: project.id,
			date: isoDate('2026-03-01'),
			durationMinutes: 60
		})
	);
	const { document } = await s.draft('invoice');
	unwrap(
		await addTimeEntriesToDraft(ctx, scope, {
			documentId: document.id,
			entryIds: [entry.id],
			grouping: 'single'
		})
	);
	return { document, entry };
}

describe('updatePipeline()', () => {
	it('renames a Vorgang, also once documents are finalized', async () => {
		const s = await setup();
		const { document } = await s.draft();
		unwrap(await finalizeDocument(s.ctx, scope, { documentId: document.id }));
		const renamed = unwrap(
			await updatePipeline(s.ctx, scope, { pipelineId: s.pipeline.id, title: '  Neuer Titel ' })
		);
		expect(renamed.title).toBe('Neuer Titel');
		expect((await s.ctx.repos.pipelines.findById(scope, s.pipeline.id))?.title).toBe('Neuer Titel');
	});

	it('refuses an empty title', async () => {
		const s = await setup();
		const result = await updatePipeline(s.ctx, scope, { pipelineId: s.pipeline.id, title: '  ' });
		expect(result.ok).toBe(false);
	});

	it('moves a Vorgang of drafts to another client and follows the client language', async () => {
		const s = await setup();
		const { document } = await s.draft();
		const french = unwrap(
			await createClient(s.ctx, scope, testClientInput({ name: 'Sàrl', language: 'fr' }))
		);
		const moved = unwrap(
			await updatePipeline(s.ctx, scope, { pipelineId: s.pipeline.id, clientId: french.id })
		);
		expect(moved.clientId).toBe(french.id);
		expect((await s.ctx.repos.documents.findById(scope, document.id))?.language).toBe('fr');
	});

	it('keeps the client once a document is finalized, the snapshot names the old one', async () => {
		const s = await setup();
		const { document } = await s.draft();
		unwrap(await finalizeDocument(s.ctx, scope, { documentId: document.id }));
		const result = await updatePipeline(s.ctx, scope, {
			pipelineId: s.pipeline.id,
			clientId: s.other.id
		});
		expect(result).toMatchObject({ ok: false, error: { code: 'precondition_failed' } });
		expect((await s.ctx.repos.pipelines.findById(scope, s.pipeline.id))?.clientId).toBe(
			s.client.id
		);
	});

	it('accepts the current client on a finalized Vorgang', async () => {
		const s = await setup();
		const { document } = await s.draft();
		unwrap(await finalizeDocument(s.ctx, scope, { documentId: document.id }));
		const result = await updatePipeline(s.ctx, scope, {
			pipelineId: s.pipeline.id,
			title: 'Neu',
			clientId: s.client.id
		});
		expect(result.ok).toBe(true);
	});

	it('refuses an unknown or trashed client', async () => {
		const s = await setup();
		unwrap(await deleteClient(s.ctx, scope, { clientId: s.other.id }));
		const result = await updatePipeline(s.ctx, scope, {
			pipelineId: s.pipeline.id,
			clientId: s.other.id
		});
		expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
	});

	it('refuses a new client while the lines bill time of a project of the old client', async () => {
		const s = await setup();
		await billedDraft(s, s.client.id);
		const result = await updatePipeline(s.ctx, scope, {
			pipelineId: s.pipeline.id,
			clientId: s.other.id
		});
		expect(result).toMatchObject({ ok: false, error: { code: 'precondition_failed' } });
	});

	it('allows a new client when the billed project belongs to no client', async () => {
		const s = await setup();
		await billedDraft(s, null);
		const result = await updatePipeline(s.ctx, scope, {
			pipelineId: s.pipeline.id,
			clientId: s.other.id
		});
		expect(result.ok).toBe(true);
	});

	it('does not find a trashed Vorgang', async () => {
		const s = await setup();
		unwrap(await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id }));
		const result = await updatePipeline(s.ctx, scope, { pipelineId: s.pipeline.id, title: 'X' });
		expect(result).toMatchObject({ ok: false, error: { code: 'not_found' } });
	});
});

describe('deletePipeline()', () => {
	it('refuses while a draft carries billed time, then trashes the Vorgang with its drafts in one stamp', async () => {
		const s = await setup();
		const { document, entry } = await billedDraft(s, null);
		const refused = await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id });
		expect(refused.ok).toBe(false);
		if (!refused.ok) expect(refused.error.code).toBe('precondition_failed');
		expect((await s.ctx.repos.pipelines.findById(scope, s.pipeline.id))?.deletedAt).toBeNull();
		expect(
			(await s.ctx.repos.timeEntries.findById(scope, entry.id))?.documentLineId
		).not.toBeNull();

		unwrap(await updateDraftDocument(s.ctx, scope, { documentId: document.id, lines: [] }));
		unwrap(await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id }));

		const pipeline = await s.ctx.repos.pipelines.findById(scope, s.pipeline.id);
		const trashed = await s.ctx.repos.documents.findById(scope, document.id);
		expect(pipeline?.deletedAt).not.toBeNull();
		expect(trashed?.deletedAt).toBe(pipeline?.deletedAt);
		expect((await s.ctx.repos.timeEntries.findById(scope, entry.id))?.documentLineId).toBeNull();
		expect(await s.ctx.repos.pipelines.list(scope)).toEqual([]);
	});

	it('deletes an empty Vorgang', async () => {
		const s = await setup();
		expect((await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id })).ok).toBe(true);
	});

	it('refuses a Vorgang with a finalized document', async () => {
		const s = await setup();
		const { document } = await s.draft();
		await s.draft('invoice');
		unwrap(await finalizeDocument(s.ctx, scope, { documentId: document.id }));
		const result = await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id });
		expect(result).toMatchObject({ ok: false, error: { code: 'precondition_failed' } });
		expect((await s.ctx.repos.pipelines.findById(scope, s.pipeline.id))?.deletedAt).toBeNull();
	});

	it('leaves a draft alone that was already in the trash', async () => {
		const s = await setup();
		const { document } = await s.draft();
		const earlier = '2020-01-01T00:00:00.000Z';
		const stored = await s.ctx.repos.documents.findById(scope, document.id);
		await s.ctx.repos.documents.update(scope, { ...stored!, deletedAt: earlier as never });
		unwrap(await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id }));
		expect((await s.ctx.repos.documents.findById(scope, document.id))?.deletedAt).toBe(earlier);
	});
});

describe('Vorgang in the trash', () => {
	it('lists the Vorgang without the drafts that went with it and restores them together', async () => {
		const s = await setup();
		const { document } = await s.draft();
		unwrap(await deletePipeline(s.ctx, scope, { pipelineId: s.pipeline.id }));

		const trash = await listTrash(s.ctx, scope);
		expect(trash.pipelines.map((p) => p.id)).toEqual([s.pipeline.id]);
		expect(trash.documents).toEqual([]);

		unwrap(await restoreFromTrash(s.ctx, scope, { kind: 'pipeline', id: s.pipeline.id }));
		expect((await s.ctx.repos.documents.findById(scope, document.id))?.deletedAt).toBeNull();
		expect((await s.ctx.repos.pipelines.findById(scope, s.pipeline.id))?.deletedAt).toBeNull();
	});
});
