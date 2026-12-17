import { ApiError } from '$lib/api/client';
import type { ImportPreview, ImportPreviewRow, ImportPreviewTarget } from '$lib/api/types';

/**
 * Pacing for the mutation limit in lib/server/rate-limit.ts (bucket of 60, refill 1 per
 * second). The burst leaves room for whatever else the person does meanwhile; the
 * interval stays above the refill, so the import cannot empty the bucket by itself.
 */
export const IMPORT_BURST = 40;
export const IMPORT_INTERVAL_MS = 1100;

const RETRY_WAIT_MS = 10_000;
const MAX_ATTEMPTS = 6;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface Pacer {
	wait(): Promise<void>;
}

export function createPacer(options: {
	burst?: number;
	intervalMs?: number;
	now?: () => number;
	sleep?: (ms: number) => Promise<void>;
}): Pacer {
	const burst = options.burst ?? IMPORT_BURST;
	const intervalMs = options.intervalMs ?? IMPORT_INTERVAL_MS;
	const now = options.now ?? Date.now;
	const sleep = options.sleep ?? wait;
	let tokens = burst;
	let refilledAt = now();

	const refill = () => {
		const current = now();
		tokens = Math.min(burst, tokens + (current - refilledAt) / intervalMs);
		refilledAt = current;
	};

	return {
		wait: async () => {
			refill();
			if (tokens < 1) {
				await sleep(Math.ceil((1 - tokens) * intervalMs));
				refill();
			}
			tokens -= 1;
		}
	};
}

/** Larger files would not fit the host's body limit once the preview answers as JSON. */
export const MAX_IMPORT_FILE_BYTES = 1_000_000;

/** UTF-8, or the Windows encoding of a plain "CSV" save from Excel. */
export function decodeCsvBytes(bytes: ArrayBuffer): string {
	try {
		return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
	} catch {
		return new TextDecoder('windows-1252').decode(bytes);
	}
}

const ready = (preview: ImportPreview) => preview.rows.filter((row) => row.status === 'ok');
const key = (text: string) => text.toLowerCase();

/** Requests the import will send, projects and tasks to create included. */
export function importRequestCount(preview: ImportPreview): number {
	const rows = ready(preview);
	const projects = new Set<string>();
	const tasks = new Set<string>();
	for (const { target } of rows) {
		if (!target) continue;
		if (!target.projectId) projects.add(key(target.project));
		if (!target.taskId && target.task) tasks.add(`${key(target.project)}|${key(target.task)}`);
	}
	return rows.length + projects.size + tasks.size;
}

export function estimateImportSeconds(requests: number): number {
	return (Math.max(0, requests - IMPORT_BURST) * IMPORT_INTERVAL_MS) / 1000;
}

export interface FailedRow {
	row: number;
	label: string;
	message: string;
}

export interface ImportReport {
	created: number;
	/** Already there before the import. */
	skipped: number;
	failed: FailedRow[];
	/** Left over when the import was stopped. */
	notProcessed: number;
}

export interface RunImportOptions {
	post: (path: string, body: unknown) => Promise<unknown>;
	pacer: Pacer;
	sleep?: (ms: number) => Promise<void>;
	cancelled?: () => boolean;
	onProgress?: (done: number, total: number) => void;
}

const CREATE_PATHS = {
	clients: '/clients',
	items: '/catalog-items',
	expenses: '/expenses',
	time: '/time-entries'
} as const;

const failureMessage = (error: unknown) =>
	error instanceof ApiError ? error.userMessage : 'Keine Antwort vom Server. Bitte Eintrag prüfen.';

/**
 * Writes the rows of a preview one by one through the regular create endpoints. Only
 * a refused request (429) is sent again: after a broken connection the row may already
 * exist, and the next import of the same file skips what did arrive.
 */
export async function runImport(
	preview: ImportPreview,
	options: RunImportOptions
): Promise<ImportReport> {
	const sleep = options.sleep ?? wait;

	async function send<T>(path: string, body: unknown): Promise<T> {
		for (let attempt = 1; ; attempt++) {
			await options.pacer.wait();
			try {
				return (await options.post(path, body)) as T;
			} catch (error) {
				const refused = error instanceof ApiError && error.status === 429;
				if (!refused || attempt >= MAX_ATTEMPTS || options.cancelled?.()) throw error;
				await sleep(RETRY_WAIT_MS);
				if (options.cancelled?.()) throw error;
			}
		}
	}

	type Outcome = { id: string } | { problem: string };
	const projects = new Map<string, Outcome>();
	const tasks = new Map<string, Outcome>();

	async function ensure(
		cache: Map<string, Outcome>,
		cacheKey: string,
		create: () => Promise<{ id: string }>,
		name: string
	): Promise<Outcome> {
		const known = cache.get(cacheKey);
		if (known) return known;
		const outcome: Outcome = await create().catch((error: unknown) => ({
			problem: `${name}: ${failureMessage(error)}`
		}));
		cache.set(cacheKey, outcome);
		return outcome;
	}

	async function timeEntryBody(
		row: ImportPreviewRow,
		target: ImportPreviewTarget
	): Promise<{ body: unknown } | { problem: string }> {
		const project: Outcome = target.projectId
			? { id: target.projectId }
			: await ensure(
					projects,
					key(target.project),
					() =>
						send<{ id: string }>('/projects', {
							name: target.project,
							...(target.hourlyRate === undefined ? {} : { hourlyRate: target.hourlyRate })
						}),
					`Projekt «${target.project}»`
				);
		if ('problem' in project) return project;
		// Only our own time file names no task: the entry goes on the project alone.
		if (!target.taskId && !target.task) return { body: { ...row.input, projectId: project.id } };
		const task: Outcome = target.taskId
			? { id: target.taskId }
			: await ensure(
					tasks,
					`${project.id}|${key(target.task)}`,
					() => send<{ id: string }>(`/projects/${project.id}/tasks`, { name: target.task }),
					`Aufgabe «${target.task}»`
				);
		if ('problem' in task) return task;
		return { body: { ...row.input, projectId: project.id, taskId: task.id } };
	}

	const failed: FailedRow[] = [];
	let created = 0;
	let skipped = 0;
	for (const row of preview.rows) {
		if (row.status === 'duplicate') skipped += 1;
		if (row.status === 'error') {
			failed.push({
				row: row.row,
				label: row.label,
				message: row.errors.map((e) => `${e.column}: ${e.message}`).join(', ')
			});
		}
	}

	const rows = ready(preview);
	let done = 0;
	let notProcessed = 0;
	for (const row of rows) {
		if (options.cancelled?.()) {
			notProcessed = rows.length - done;
			break;
		}
		const resolved = row.target
			? await timeEntryBody(row, row.target)
			: { body: row.input as unknown };
		if ('problem' in resolved) {
			failed.push({ row: row.row, label: row.label, message: resolved.problem });
		} else {
			try {
				await send(CREATE_PATHS[preview.kind], resolved.body);
				created += 1;
			} catch (error) {
				failed.push({ row: row.row, label: row.label, message: failureMessage(error) });
			}
		}
		done += 1;
		options.onProgress?.(done, rows.length);
	}

	failed.sort((a, b) => a.row - b.row);
	return { created, skipped, failed, notProcessed };
}
