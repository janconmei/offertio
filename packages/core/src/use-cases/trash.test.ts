import { describe, expect, it } from 'vitest';
import { fixedClock } from '../ports/defaults';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { seedOrganisation, testClientInput, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createClient } from './clients';
import { deleteClient } from './master-data';
import { createPipeline } from './pipelines';
import { createDocument } from './documents/create-document';
import { deleteDraftDocument } from './documents/bill-time';
import { createExpense, deleteExpense } from './expenses';
import {
	createProject,
	createTask,
	createTimeEntry,
	deleteProject,
	deleteTask,
	deleteTimeEntry
} from './time';
import { countTrash, listTrash, restoreFromTrash } from './trash';

const scope = testScope();

describe('countTrash', () => {
	it('counts what the page lists: a deleted project with its tasks is one row', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		expect(await countTrash(ctx, scope)).toEqual({ count: 0 });
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		unwrap(await deleteProject(ctx, scope, { projectId: project.id }));
		unwrap(await deleteClient(ctx, scope, { clientId: client.id }));
		expect(await countTrash(ctx, scope)).toEqual({ count: 2 });
	});
});

describe('trash', () => {
	it('lists trashed rows of every kind and restores them', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const draft = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'offer', lines: [] })
		);
		const expense = unwrap(
			await createExpense(ctx, scope, {
				category: 'software',
				vendor: 'Vendor',
				description: 'Lizenz',
				amount: rappen(1200),
				date: isoDate('2026-03-01')
			})
		);
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-03-01'),
				durationMinutes: 30
			})
		);

		unwrap(await deleteDraftDocument(ctx, scope, { documentId: draft.document.id }));
		unwrap(await deleteExpense(ctx, scope, { expenseId: expense.id }));
		unwrap(await deleteProject(ctx, scope, { projectId: project.id }));
		unwrap(await deleteClient(ctx, scope, { clientId: client.id }));

		const trash = await listTrash(ctx, scope);
		expect(trash.clients.map((c) => c.id)).toEqual([client.id]);
		expect(trash.documents.map((d) => d.id)).toEqual([draft.document.id]);
		expect(trash.expenses.map((e) => e.id)).toEqual([expense.id]);
		expect(trash.projects.map((p) => p.id)).toEqual([project.id]);
		// Cascaded rows are not listed on their own; they travel with the project.
		expect(trash.timeEntries).toEqual([]);

		// The project cascade comes back as one.
		unwrap(await restoreFromTrash(ctx, scope, { kind: 'project', id: project.id }));
		expect((await ctx.repos.tasks.findById(scope, task.id))?.deletedAt).toBeNull();
		expect((await ctx.repos.timeEntries.findById(scope, entry.id))?.deletedAt).toBeNull();

		// An entry trashed on its own only comes back on its own.
		unwrap(await deleteTimeEntry(ctx, scope, { entryId: entry.id }));
		expect((await listTrash(ctx, scope)).timeEntries.map((e) => e.id)).toEqual([entry.id]);
		unwrap(await restoreFromTrash(ctx, scope, { kind: 'time_entry', id: entry.id }));

		unwrap(await restoreFromTrash(ctx, scope, { kind: 'client', id: client.id }));
		unwrap(await restoreFromTrash(ctx, scope, { kind: 'document', id: draft.document.id }));
		unwrap(await restoreFromTrash(ctx, scope, { kind: 'expense', id: expense.id }));
		const after = await listTrash(ctx, scope);
		expect(Object.values(after).every((rows) => rows.length === 0)).toBe(true);

		// Restoring something live is a 404, not a silent success.
		expect((await restoreFromTrash(ctx, scope, { kind: 'client', id: client.id })).ok).toBe(false);
	});

	it('keeps individually trashed entries in the trash when their project is restored', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		const earlier = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-03-01'),
				durationMinutes: 30
			})
		);
		const withProject = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				date: isoDate('2026-03-02'),
				durationMinutes: 30
			})
		);
		unwrap(await deleteTimeEntry(ctx, scope, { entryId: earlier.id }));
		// A later moment, so the cascade stamp differs from the individual deletion.
		const later = testContext({
			clock: fixedClock('2026-03-01T11:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		unwrap(await deleteProject(later, scope, { projectId: project.id }));
		expect((await listTrash(later, scope)).timeEntries.map((e) => e.id)).toEqual([earlier.id]);

		unwrap(await restoreFromTrash(later, scope, { kind: 'project', id: project.id }));
		expect((await ctx.repos.timeEntries.findById(scope, withProject.id))?.deletedAt).toBeNull();
		expect((await ctx.repos.timeEntries.findById(scope, earlier.id))?.deletedAt).not.toBeNull();
		expect((await ctx.repos.tasks.findById(scope, task.id))?.deletedAt).toBeNull();

		// Restoring the entry later keeps its task because the task is live again.
		const restored = unwrap(
			await restoreFromTrash(later, scope, { kind: 'time_entry', id: earlier.id })
		);
		expect(restored.kind).toBe('time_entry');
		expect((await ctx.repos.timeEntries.findById(scope, earlier.id))?.taskId).toBe(task.id);
	});

	it('restores a task together with the time entries trashed with it', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		const entry = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-03-01'),
				durationMinutes: 30
			})
		);
		unwrap(await deleteTask(ctx, scope, { taskId: task.id }));

		const trash = await listTrash(ctx, scope);
		expect(trash.tasks.map((t) => t.id)).toEqual([task.id]);
		// The entries travel with their task, like tasks travel with a project.
		expect(trash.timeEntries).toEqual([]);

		unwrap(await restoreFromTrash(ctx, scope, { kind: 'task', id: task.id }));
		expect((await ctx.repos.tasks.findById(scope, task.id))?.deletedAt).toBeNull();
		const restored = await ctx.repos.timeEntries.findById(scope, entry.id);
		expect(restored?.deletedAt).toBeNull();
		expect(restored?.taskId).toBe(task.id);
		expect((await listTrash(ctx, scope)).tasks).toEqual([]);
	});

	it('leaves an entry trashed earlier in the trash when its task comes back', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		const earlier = unwrap(
			await createTimeEntry(ctx, scope, {
				projectId: project.id,
				taskId: task.id,
				date: isoDate('2026-03-01'),
				durationMinutes: 30
			})
		);
		unwrap(await deleteTimeEntry(ctx, scope, { entryId: earlier.id }));
		const later = testContext({
			clock: fixedClock('2026-03-01T11:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		unwrap(await deleteTask(later, scope, { taskId: task.id }));
		unwrap(await restoreFromTrash(later, scope, { kind: 'task', id: task.id }));
		expect((await ctx.repos.timeEntries.findById(scope, earlier.id))?.deletedAt).not.toBeNull();
	});

	it('refuses to restore a task whose project is still trashed', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		const task = unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		unwrap(await deleteTask(ctx, scope, { taskId: task.id }));
		const later = testContext({
			clock: fixedClock('2026-03-01T11:00:00Z'),
			repos: ctx.repos,
			ids: ctx.ids,
			files: ctx.files
		});
		unwrap(await deleteProject(later, scope, { projectId: project.id }));
		// Trashed before the project, so it is still listed on its own.
		expect((await listTrash(later, scope)).tasks.map((t) => t.id)).toEqual([task.id]);

		const refused = await restoreFromTrash(later, scope, { kind: 'task', id: task.id });
		expect(refused.ok).toBe(false);
		unwrap(await restoreFromTrash(later, scope, { kind: 'project', id: project.id }));
		unwrap(await restoreFromTrash(later, scope, { kind: 'task', id: task.id }));
		expect((await ctx.repos.tasks.findById(scope, task.id))?.deletedAt).toBeNull();
	});

	it('does not list a task that went with its project', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const project = unwrap(await createProject(ctx, scope, { name: 'P', hourlyRate: rappen(100) }));
		unwrap(await createTask(ctx, scope, { projectId: project.id, name: 'T' }));
		unwrap(await deleteProject(ctx, scope, { projectId: project.id }));
		expect((await listTrash(ctx, scope)).tasks).toEqual([]);
	});

	it('refuses to restore a document whose Vorgang is still trashed', async () => {
		const ctx = testContext();
		seedOrganisation(ctx);
		const client = unwrap(await createClient(ctx, scope, testClientInput()));
		const pipeline = unwrap(
			await createPipeline(ctx, scope, { clientId: client.id, title: 'Job' })
		);
		const draft = unwrap(
			await createDocument(ctx, scope, { pipelineId: pipeline.id, type: 'invoice', lines: [] })
		);
		unwrap(await deleteDraftDocument(ctx, scope, { documentId: draft.document.id }));
		const stored = await ctx.repos.pipelines.findById(scope, pipeline.id);
		await ctx.repos.pipelines.update(scope, { ...stored!, deletedAt: stored!.updatedAt });
		const result = await restoreFromTrash(ctx, scope, { kind: 'document', id: draft.document.id });
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('precondition_failed');
	});
});
