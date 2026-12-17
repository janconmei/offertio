import { z } from 'zod';
import { toIsoDateTime, type IsoDateTime } from '../../shared/dates';
import { domainError, err, ok, type Result } from '../../shared/result';
import { UuidSchema, NonNegativeRappenSchema } from '../../shared/schemas';
import { formatPdfDate } from '../../pdf/format';
import {
	hoursFromMinutes,
	isBillableNow,
	type Project,
	type Task,
	type TimeEntry
} from '../../time/project';
import type { Document } from '../../documents/document';
import type { Scope, UseCaseContext } from '../../ports';
import { loadDocument, requireDraft, touch } from '../shared';
import { linesToInput } from './build-lines';
import type { LineInput } from './inputs';
import { updateDraftDocument } from './update-draft-document';
import type { DocumentWithLines } from './create-document';

export const TIME_GROUPINGS = ['single', 'by_task', 'by_date'] as const;
export type TimeGrouping = (typeof TIME_GROUPINGS)[number];

export const AddTimeEntriesInputSchema = z.object({
	documentId: UuidSchema,
	entryIds: z.array(UuidSchema).min(1).max(1000),
	grouping: z.enum(TIME_GROUPINGS).default('by_task'),
	/** Overrides the project's hourly rate. */
	hourlyRate: NonNegativeRappenSchema.optional()
});
export type AddTimeEntriesInput = z.infer<typeof AddTimeEntriesInputSchema>;

/**
 * Lines from billable time, grouped like the old import: one line, one per task,
 * or one per day. Quantity is hours with two decimals; the amount is quantity ×
 * rate as everywhere else (the old app rounded the two separately).
 */
export function buildTimeLines(
	entries: readonly TimeEntry[],
	project: Pick<Project, 'id' | 'name' | 'hourlyRate'>,
	tasks: readonly Pick<Task, 'id' | 'name'>[],
	grouping: TimeGrouping,
	hourlyRate: Project['hourlyRate'] = project.hourlyRate
): { lines: LineInput[]; entryIdsByLine: string[][] } {
	const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
	const groups = new Map<string, TimeEntry[]>();
	for (const entry of sorted) {
		const key =
			grouping === 'single'
				? 'all'
				: grouping === 'by_task'
					? (entry.taskId ?? 'no-task')
					: entry.date;
		groups.set(key, [...(groups.get(key) ?? []), entry]);
	}
	const lines: LineInput[] = [];
	const entryIdsByLine: string[][] = [];
	for (const [key, group] of groups) {
		const minutes = group.reduce((sum, e) => sum + e.durationMinutes, 0);
		const first = group[0]!;
		const last = group[group.length - 1]!;
		const range =
			first.date === last.date
				? formatPdfDate(first.date)
				: `${formatPdfDate(first.date)} - ${formatPdfDate(last.date)}`;
		let name: string;
		let description: string;
		if (grouping === 'single') {
			name = project.name;
			description = `Erfasste Zeit: ${range}`;
		} else if (grouping === 'by_task') {
			name = tasks.find((t) => t.id === key)?.name ?? 'Allgemeine Arbeiten';
			description = group
				.map((e) => e.description)
				.filter((d): d is string => !!d)
				.join(', ');
		} else {
			name = formatPdfDate(first.date);
			description = group
				.map((e) => e.description ?? tasks.find((t) => t.id === e.taskId)?.name ?? null)
				.filter((d): d is string => !!d)
				.join(', ');
		}
		const line: LineInput = {
			name,
			quantity: hoursFromMinutes(minutes),
			unit: 'hour',
			unitPrice: hourlyRate,
			projectId: project.id
		};
		if (description) line.description = description;
		lines.push(line);
		entryIdsByLine.push(group.map((e) => e.id));
	}
	return { lines, entryIdsByLine };
}

/**
 * Appends billed time to a draft and locks the entries on their lines
 * (Invariante 10). Entries already billed or not billable are refused.
 */
export async function addTimeEntriesToDraft(
	ctx: UseCaseContext,
	scope: Scope,
	input: AddTimeEntriesInput
): Promise<Result<DocumentWithLines>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const draft = requireDraft(loaded.value);
	if (!draft.ok) return draft;
	if (draft.value.type === 'delivery_note')
		return err(domainError('validation', 'Delivery notes carry no billed time'));

	const entries = await ctx.repos.timeEntries.listByIds(scope, input.entryIds);
	if (entries.length !== input.entryIds.length)
		return err(domainError('not_found', 'Some time entries were not found'));
	const blocked = entries.filter((e) => !isBillableNow(e));
	if (blocked.length > 0) {
		return err(
			domainError('precondition_failed', 'Some time entries are already billed or not billable', {
				entryIds: blocked.map((e) => e.id)
			})
		);
	}
	const projectIds = [...new Set(entries.map((e) => e.projectId))];
	if (projectIds.length !== 1)
		return err(domainError('validation', 'Time entries must belong to one project'));
	const project = await ctx.repos.projects.findById(scope, projectIds[0]!);
	if (!project) return err(domainError('not_found', 'Project not found'));
	const tasks = await ctx.repos.tasks.listByProject(scope, project.id);

	const built = buildTimeLines(
		entries,
		project,
		tasks,
		input.grouping,
		input.hourlyRate ?? project.hourlyRate
	);
	const existing = linesToInput(
		await ctx.repos.documentLines.listByDocument(scope, draft.value.id)
	);
	const updated = await updateDraftDocument(ctx, scope, {
		documentId: draft.value.id,
		lines: [...existing, ...built.lines]
	});
	if (!updated.ok) return updated;

	const newLines = updated.value.lines.slice(existing.length);
	for (const [i, ids] of built.entryIdsByLine.entries()) {
		const line = newLines[i];
		if (!line) continue;
		for (const entry of entries.filter((e) => ids.includes(e.id))) {
			await ctx.repos.timeEntries.update(scope, touch(ctx, { ...entry, documentLineId: line.id }));
		}
	}
	return updated;
}

/** Trashing a draft releases its time entries (Invariante 10, second sentence). */
export async function deleteDraftDocument(
	ctx: UseCaseContext,
	scope: Scope,
	input: { documentId: z.infer<typeof UuidSchema> }
): Promise<Result<void>> {
	const loaded = await loadDocument(ctx, scope, input.documentId);
	if (!loaded.ok) return loaded;
	const draft = requireDraft(loaded.value);
	if (!draft.ok) return draft;
	return trashDrafts(ctx, scope, [draft.value], toIsoDateTime(ctx.clock.now()));
}

/**
 * Trashes drafts under one timestamp. A draft that bills time from the time tracking is
 * refused: restoring it from the trash would bill the hours again while the entries
 * look open (decision 44). Removing the time lines in the editor frees them first.
 */
export async function trashDrafts(
	ctx: UseCaseContext,
	scope: Scope,
	drafts: readonly Document[],
	deletedAt: IsoDateTime
): Promise<Result<void>> {
	const lines = await ctx.repos.documentLines.listByDocuments(
		scope,
		drafts.map((d) => d.id)
	);
	const entries = await ctx.repos.timeEntries.listByDocumentLines(
		scope,
		lines.map((l) => l.id)
	);
	if (entries.length > 0) {
		return err(
			domainError('precondition_failed', 'Drafts with billed time entries cannot be deleted', {
				hint: 'Der Entwurf enthält Stunden aus der Zeiterfassung. Entferne zuerst diese Positionen im Editor, dann lässt er sich löschen.'
			})
		);
	}
	for (const draft of drafts) {
		await ctx.repos.documents.update(scope, touch(ctx, { ...draft, deletedAt }));
	}
	return ok(undefined);
}
