import { z } from 'zod';
import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import { UuidSchema } from '../shared/schemas';
import type { Project } from '../time/project';
import {
	IMPORT_KINDS,
	parseImportFile,
	type ImportKind,
	type ImportRowError,
	type ParsedImportRow
} from '../import/rows';
import { isTimeJson, parseTimeJson } from '../import/time-json';
import type { Scope, UseCaseContext } from '../ports';

/**
 * About 10’000 ordinary rows. The preview answers with every row as JSON, and the
 * host (Vercel functions) refuses bodies above 4.5 MB in either direction.
 */
export const MAX_IMPORT_CHARS = 1_000_000;

export const PreviewImportInputSchema = z
	.object({
		kind: z.enum(IMPORT_KINDS),
		csv: z.string().min(1).max(MAX_IMPORT_CHARS),
		/** Time rows only: everything goes into this project, as on the project page. */
		projectId: UuidSchema.optional()
	})
	.refine((v) => v.projectId === undefined || v.kind === 'time', {
		message: 'projectId applies to time imports only',
		path: ['projectId']
	});
export type PreviewImportInput = z.infer<typeof PreviewImportInputSchema>;

export type ImportRowStatus = 'ok' | 'duplicate' | 'error';

export interface ImportPreviewTarget {
	project: string;
	task: string;
	/** A rate the file gives for a project it creates, in Rappen. */
	hourlyRate?: number;
	projectId: Uuid | null;
	taskId: Uuid | null;
}

export interface ImportPreviewRow {
	row: number;
	status: ImportRowStatus;
	label: string;
	errors: ImportRowError[];
	input: Record<string, unknown> | null;
	target: ImportPreviewTarget | null;
}

export interface ImportPreview {
	kind: ImportKind;
	rowCount: number;
	/** The file as a whole cannot be read; `rows` is empty then. */
	fileError: string | null;
	rows: ImportPreviewRow[];
}

/** Each project costs two reads; a file naming many of them must not run them one by one. */
const PROJECT_LOOKUP_CHUNK = 10;

const lower = (value: unknown) => String(value ?? '').toLowerCase();

const SEVERAL_PROJECTS =
	'Die Datei enthält mehrere Projekte. Importiere sie unter «Daten», dort wird jedes Projekt einzeln übernommen.';

type Resolved = Pick<ImportPreviewRow, 'status' | 'target'>;
type Resolver = (row: ParsedImportRow) => Resolved;

const plain = (
	known: ReadonlySet<string>,
	key: (input: Record<string, unknown>) => string
): Resolver => {
	// Rows earlier in the file count as well: a list with a repeat creates one record.
	const seen = new Set(known);
	return (row) => {
		if (!row.input) return { status: 'ok', target: null };
		const rowKey = key(row.input);
		if (seen.has(rowKey)) return { status: 'duplicate', target: null };
		seen.add(rowKey);
		return { status: 'ok', target: null };
	};
};

const entryKey = (entry: {
	date: unknown;
	startTime?: unknown;
	endTime?: unknown;
	durationMinutes?: unknown;
}) =>
	[entry.date, entry.startTime ?? '', entry.endTime ?? '', entry.durationMinutes ?? ''].join('|');

const expenseKey = (expense: { date: unknown; vendor: unknown; description: unknown }) =>
	[expense.date, lower(expense.vendor), lower(expense.description)].join('|');

async function timeResolver(
	ctx: UseCaseContext,
	scope: Scope,
	rows: readonly ParsedImportRow[],
	into: Project | null
): Promise<Resolver> {
	const names = new Set(rows.map((r) => lower(r.target?.project)));
	const projects = new Map(
		(into ? [into] : await ctx.repos.projects.list(scope))
			.filter((p) => into !== null || names.has(lower(p.name)))
			.map((p) => [lower(p.name), p])
	);
	const tasks = new Map<string, Uuid>();
	const booked = new Set<string>();
	const named = [...projects.values()];
	for (let i = 0; i < named.length; i += PROJECT_LOOKUP_CHUNK) {
		await Promise.all(
			named.slice(i, i + PROJECT_LOOKUP_CHUNK).map(async (project) => {
				const [projectTasks, entries] = await Promise.all([
					ctx.repos.tasks.listByProject(scope, project.id),
					ctx.repos.timeEntries.listByProject(scope, project.id)
				]);
				const taskNames = new Map(projectTasks.map((t) => [t.id as string, lower(t.name)]));
				for (const task of projectTasks) tasks.set(`${project.id}|${lower(task.name)}`, task.id);
				for (const entry of entries) {
					const taskName = entry.taskId ? (taskNames.get(entry.taskId) ?? '') : '';
					// Entries with times also carry the derived minutes; the file rows do not.
					const shape =
						entry.startTime && entry.endTime
							? { date: entry.date, startTime: entry.startTime, endTime: entry.endTime }
							: { date: entry.date, durationMinutes: entry.durationMinutes };
					booked.add(`${project.id}|${taskName}|${entryKey(shape)}`);
				}
			})
		);
	}
	// Rows with start and end repeat only by mistake; two equal durations can be real work.
	const seen = new Set<string>();
	return (row) => {
		if (!row.target || !row.input) return { status: 'ok', target: null };
		const project = into ?? projects.get(lower(row.target.project));
		const taskId = project ? (tasks.get(`${project.id}|${lower(row.target.task)}`) ?? null) : null;
		const entry = entryKey(row.input as never);
		const key = project ? `${project.id}|${lower(row.target.task)}|${entry}` : null;
		const inFile =
			'startTime' in row.input
				? `${lower(row.target.project)}|${lower(row.target.task)}|${entry}`
				: null;
		const repeated = inFile !== null && seen.has(inFile);
		if (inFile !== null) seen.add(inFile);
		return {
			status: repeated || (key !== null && booked.has(key)) ? 'duplicate' : 'ok',
			target: {
				...row.target,
				project: into?.name ?? row.target.project,
				projectId: project?.id ?? null,
				taskId
			}
		};
	};
}

/** Rows matching existing data, by the same keys the old import used to find them. */
async function resolverFor(
	ctx: UseCaseContext,
	scope: Scope,
	kind: ImportKind,
	rows: readonly ParsedImportRow[],
	into: Project | null
): Promise<Resolver> {
	switch (kind) {
		case 'clients': {
			const names = (await ctx.repos.clients.list(scope)).map((c) => lower(c.name));
			return plain(new Set(names), (input) => lower(input['name']));
		}
		case 'items': {
			const items = await ctx.repos.catalogItems.list(scope, { includeInactive: true });
			return plain(new Set(items.map((i) => lower(i.name))), (input) => lower(input['name']));
		}
		case 'expenses': {
			const expenses = await ctx.repos.expenses.list(scope);
			return plain(new Set(expenses.map(expenseKey)), (input) =>
				expenseKey(input as { date: unknown; vendor: unknown; description: unknown })
			);
		}
		case 'time':
			return timeResolver(ctx, scope, rows, into);
	}
}

/**
 * Reads a CSV file against the rules of manual entry and the data already there, so the
 * person sees what would happen before anything is written. Reads only: the writing goes
 * row by row through the regular create endpoints.
 */
export async function previewImport(
	ctx: UseCaseContext,
	scope: Scope,
	input: PreviewImportInput
): Promise<Result<ImportPreview>> {
	let into: Project | null = null;
	if (input.projectId) {
		into = await ctx.repos.projects.findById(scope, input.projectId);
		if (!into || into.deletedAt !== null)
			return err(domainError('not_found', 'Project not found', { projectId: input.projectId }));
	}
	const parsed =
		input.kind === 'time' && isTimeJson(input.csv)
			? parseTimeJson(input.csv)
			: parseImportFile(input.kind, input.csv);
	const fileError = !parsed.ok
		? parsed.error
		: into &&
			  new Set(parsed.rows.flatMap((r) => r.target ?? []).map((t) => lower(t.project))).size > 1
			? SEVERAL_PROJECTS
			: null;
	if (!parsed.ok || fileError !== null)
		return ok({ kind: input.kind, rowCount: 0, fileError, rows: [] });
	const resolve = await resolverFor(ctx, scope, input.kind, parsed.rows, into);
	const rows = parsed.rows.map((row): ImportPreviewRow => {
		const resolved: Resolved =
			row.errors.length > 0 ? { status: 'error', target: null } : resolve(row);
		return { ...row, ...resolved };
	});
	return ok({ kind: input.kind, rowCount: rows.length, fileError: null, rows });
}
