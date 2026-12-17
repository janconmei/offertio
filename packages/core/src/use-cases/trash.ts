import { z } from 'zod';
import type { Uuid } from '../shared/ids';
import { UuidSchema } from '../shared/schemas';
import { domainError, err, ok, type Result } from '../shared/result';
import type { Client } from '../entities/client';
import type { CatalogItem } from '../entities/catalog-item';
import type { Document, Pipeline } from '../documents/document';
import type { Project, Task, TimeEntry } from '../time/project';
import type { Expense } from '../expenses/expense';
import type { Scope, UseCaseContext } from '../ports';
import { touch } from './shared';

/**
 * The trash is `deleted_at` on the tables themselves (datenmodell, "Papierkorb").
 * Restoring clears it; a project brings back the tasks and time entries that were
 * trashed together with it, a task the time entries trashed with it. There is no permanent deletion in v2: finalized
 * documents keep their provenance (Invariante 12), and a trashed row costs nothing.
 */
export const TRASH_KINDS = [
	'client',
	'catalog_item',
	'project',
	'task',
	'pipeline',
	'document',
	'expense',
	'time_entry'
] as const;
export type TrashKind = (typeof TRASH_KINDS)[number];

export const RestoreInputSchema = z.object({ kind: z.enum(TRASH_KINDS), id: UuidSchema });
export type RestoreInput = z.infer<typeof RestoreInputSchema>;

export interface TrashView {
	clients: Client[];
	catalogItems: CatalogItem[];
	projects: Project[];
	tasks: Task[];
	pipelines: Pipeline[];
	documents: Document[];
	expenses: Expense[];
	timeEntries: TimeEntry[];
}

export async function listTrash(ctx: UseCaseContext, scope: Scope): Promise<TrashView> {
	const [clients, catalogItems, projects, tasks, pipelines, documents, expenses, timeEntries] =
		await Promise.all([
			ctx.repos.clients.listDeleted(scope),
			ctx.repos.catalogItems.listDeleted(scope),
			ctx.repos.projects.listDeleted(scope),
			ctx.repos.tasks.listDeleted(scope),
			ctx.repos.pipelines.listDeleted(scope),
			ctx.repos.documents.listDeleted(scope),
			ctx.repos.expenses.listDeleted(scope),
			ctx.repos.timeEntries.listDeleted(scope)
		]);
	// Rows trashed as part of a project cascade travel with the project; listing
	// them on their own would offer a restore that fails until the project is back.
	const cascadeStamps = new Map(projects.map((p) => [p.id, p.deletedAt]));
	const taskStamps = new Map(tasks.map((t) => [t.id, t.deletedAt]));
	const pipelineStamps = new Map(pipelines.map((p) => [p.id, p.deletedAt]));
	return {
		clients,
		catalogItems,
		projects,
		tasks: tasks.filter((t) => cascadeStamps.get(t.projectId) !== t.deletedAt),
		pipelines,
		// Drafts trashed with their Vorgang come back with it, like tasks with a project.
		documents: documents.filter((d) => pipelineStamps.get(d.pipelineId) !== d.deletedAt),
		expenses,
		timeEntries: timeEntries.filter(
			(e) =>
				cascadeStamps.get(e.projectId) !== e.deletedAt &&
				!(e.taskId !== null && taskStamps.get(e.taskId) === e.deletedAt)
		)
	};
}

/** How many rows the trash page lists; rows travelling with a parent do not count. */
export function trashItemCount(view: TrashView): number {
	return Object.values(view).reduce((sum, rows) => sum + rows.length, 0);
}

export async function countTrash(ctx: UseCaseContext, scope: Scope): Promise<{ count: number }> {
	return { count: trashItemCount(await listTrash(ctx, scope)) };
}

function notFound(kind: TrashKind, id: Uuid) {
	return err(domainError('not_found', 'Nothing to restore', { kind, id }));
}

export async function restoreFromTrash(
	ctx: UseCaseContext,
	scope: Scope,
	input: RestoreInput
): Promise<Result<{ kind: TrashKind; id: Uuid }>> {
	const { kind, id } = input;
	switch (kind) {
		case 'client': {
			const row = await ctx.repos.clients.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			await ctx.repos.clients.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'catalog_item': {
			const row = await ctx.repos.catalogItems.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			await ctx.repos.catalogItems.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'project': {
			const row = await ctx.repos.projects.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			// Cascade: everything trashed in the same moment comes back with the project.
			for (const task of await ctx.repos.tasks.listByProject(scope, id, { includeDeleted: true })) {
				if (task.deletedAt === row.deletedAt)
					await ctx.repos.tasks.update(scope, touch(ctx, { ...task, deletedAt: null }));
			}
			for (const entry of await ctx.repos.timeEntries.listByProject(scope, id, {
				includeDeleted: true
			})) {
				if (entry.deletedAt === row.deletedAt)
					await ctx.repos.timeEntries.update(scope, touch(ctx, { ...entry, deletedAt: null }));
			}
			await ctx.repos.projects.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'task': {
			const row = await ctx.repos.tasks.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			const project = await ctx.repos.projects.findById(scope, row.projectId);
			if (!project || project.deletedAt !== null)
				return err(
					domainError('precondition_failed', 'Restore the project first', {
						hint: 'Zuerst das Projekt wiederherstellen.'
					})
				);
			// Cascade: entries trashed in the same moment come back; earlier ones stay in the trash.
			for (const entry of await ctx.repos.timeEntries.listByProject(scope, row.projectId, {
				includeDeleted: true
			})) {
				if (entry.taskId === id && entry.deletedAt === row.deletedAt)
					await ctx.repos.timeEntries.update(scope, touch(ctx, { ...entry, deletedAt: null }));
			}
			await ctx.repos.tasks.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'pipeline': {
			const row = await ctx.repos.pipelines.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			const client = await ctx.repos.clients.findById(scope, row.clientId);
			if (!client || client.deletedAt !== null)
				return err(
					domainError('precondition_failed', 'Restore the client first', {
						hint: 'Zuerst den Kunden wiederherstellen.'
					})
				);
			for (const draft of await ctx.repos.documents.listByPipeline(scope, id)) {
				if (draft.deletedAt === row.deletedAt)
					await ctx.repos.documents.update(scope, touch(ctx, { ...draft, deletedAt: null }));
			}
			await ctx.repos.pipelines.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'document': {
			const row = await ctx.repos.documents.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			const pipeline = await ctx.repos.pipelines.findById(scope, row.pipelineId);
			if (!pipeline || pipeline.deletedAt !== null)
				return err(
					domainError('precondition_failed', 'Restore the Vorgang first', {
						hint: 'Zuerst den Vorgang wiederherstellen.'
					})
				);
			await ctx.repos.documents.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'expense': {
			const row = await ctx.repos.expenses.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			await ctx.repos.expenses.update(scope, touch(ctx, { ...row, deletedAt: null }));
			break;
		}
		case 'time_entry': {
			const row = await ctx.repos.timeEntries.findById(scope, id);
			if (!row || row.deletedAt === null) return notFound(kind, id);
			const project = await ctx.repos.projects.findById(scope, row.projectId);
			if (!project || project.deletedAt !== null)
				return err(
					domainError('precondition_failed', 'Restore the project first', {
						hint: 'Zuerst das Projekt wiederherstellen.'
					})
				);
			const task = row.taskId ? await ctx.repos.tasks.findById(scope, row.taskId) : null;
			const taskId = task && task.deletedAt === null ? row.taskId : null;
			await ctx.repos.timeEntries.update(scope, touch(ctx, { ...row, taskId, deletedAt: null }));
			break;
		}
	}
	return ok({ kind, id });
}
