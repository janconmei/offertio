import { isoDate, zurichInstant, zurichWallClock } from '../shared/dates';
import { parseRappen } from '../shared/money';
import type { Project, Task, TimeEntry } from '../time/project';
import {
	MAX_IMPORT_ROWS,
	timeEntryRow,
	type ImportTarget,
	type ParsedImportFile,
	type ParsedImportRow
} from './rows';

/**
 * The time file of the old app and the external tracker it came from: groups are
 * projects, tasks hold the records, nodes tie a task to its group. `description`,
 * `durationOnly` and `isBillable` on a record and `hourlyRate` (Rappen) on a group
 * are ours, so an export can be read back without losing anything. So is `noTask`: the
 * task holding the entries without a task, which has to come back as none.
 */
export interface TimeFileRecord {
	start: number;
	end: number;
	description?: string;
	durationOnly?: boolean;
	isBillable?: boolean;
}

export interface TimeFile {
	groups: Record<string, { id: string; title: string; hourlyRate: number }>;
	tasks: Record<string, { id: string; title: string; noTask?: boolean; records: TimeFileRecord[] }>;
	nodes: { id: string; parent?: string }[];
}

/** The old app's bounds; timestamps outside them are corrupt. */
const MIN_TIMESTAMP = Date.UTC(2000, 0, 1);
const MAX_TIMESTAMP = Date.UTC(2100, 0, 1);

const NO_TASK_TITLE = 'Allgemein';
const GROUP_MISSING = 'Aufgabe gehört zu keinem Projekt der Datei';
const STAMP_INVALID = 'Ungültiger Zeitstempel';

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

const isStamp = (value: unknown): value is number =>
	typeof value === 'number' &&
	Number.isFinite(value) &&
	value >= MIN_TIMESTAMP &&
	value <= MAX_TIMESTAMP;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** A leading brace can only be JSON: every CSV time file starts with its column names. */
export function isTimeJson(content: string): boolean {
	return content.replace(/^﻿/, '').trimStart().startsWith('{');
}

/** Rappen from our export, or francs from the old format; absent when neither reads. */
function groupRate(group: Record<string, unknown>): number | undefined {
	const own = group['hourlyRate'];
	if (typeof own === 'number' && Number.isSafeInteger(own) && own >= 0) return own;
	const rate = group['rate'];
	const amount = isObject(rate) ? rate['amount'] : undefined;
	if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0) return undefined;
	return parseRappen(amount.toFixed(2)) ?? undefined;
}

function recordRow(
	row: number,
	target: ImportTarget,
	record: Record<string, unknown>
): ParsedImportRow {
	const base = [target.project, target.task].filter(Boolean).join(' / ');
	const { start, end } = record;
	if (!isStamp(start) || !isStamp(end)) {
		return {
			row,
			label: base,
			errors: [{ column: 'start date', message: STAMP_INVALID }],
			input: null,
			target: null
		};
	}
	const from = zurichWallClock(new Date(start));
	const to = zurichWallClock(new Date(end));
	const description = text(record['description']);
	return {
		row,
		...timeEntryRow({
			label: `${base}, ${from.date}`,
			seconds: Math.round((end - start) / 1000),
			start: from,
			end: to,
			isBillable: record['isBillable'] !== false,
			durationOnly: record['durationOnly'] === true,
			target,
			...(description ? { description } : {})
		})
	};
}

/**
 * Reads a time file into the same rows as a CSV file. Every project of the file comes
 * along; a task without a project is shown as an error instead of disappearing.
 */
export function parseTimeJson(content: string): ParsedImportFile {
	let data: unknown;
	try {
		data = JSON.parse(content.replace(/^﻿/, ''));
	} catch {
		return { ok: false, error: 'Die Datei ist kein gültiges JSON.' };
	}
	if (!isObject(data)) return { ok: false, error: 'Die Datei ist keine Zeiterfassungs-Datei.' };

	const groups = isObject(data['groups']) ? data['groups'] : {};
	const tasks = isObject(data['tasks']) ? data['tasks'] : {};
	if (Object.keys(groups).length === 0) {
		return { ok: false, error: 'Die Datei nennt keine Projekte (groups).' };
	}

	const parent = new Map<string, string>();
	for (const node of Array.isArray(data['nodes']) ? data['nodes'] : []) {
		if (isObject(node) && typeof node['id'] === 'string' && typeof node['parent'] === 'string') {
			parent.set(node['id'], node['parent']);
		}
	}

	const rows: ParsedImportRow[] = [];
	let count = 0;
	for (const [taskId, raw] of Object.entries(tasks)) {
		if (!isObject(raw)) continue;
		const records = Array.isArray(raw['records']) ? raw['records'] : [];
		if (records.length === 0) continue;
		const noTask = raw['noTask'] === true;
		const title = noTask ? '' : text(raw['title']);
		const group = groups[parent.get(taskId) ?? ''];
		const project = isObject(group) ? text(group['title']) : '';
		if (!project || (!title && !noTask)) {
			rows.push({
				row: (count += 1),
				label: title || text(raw['title']) || taskId,
				errors: [{ column: 'group', message: GROUP_MISSING }],
				input: null,
				target: null
			});
			continue;
		}
		const rate = isObject(group) ? groupRate(group) : undefined;
		const target: ImportTarget = {
			project,
			task: title,
			...(rate === undefined ? {} : { hourlyRate: rate })
		};
		for (const record of records) {
			if (count >= MAX_IMPORT_ROWS) {
				return { ok: false, error: 'Die Datei hat zu viele Einträge (höchstens 10’000).' };
			}
			rows.push(recordRow((count += 1), target, isObject(record) ? record : {}));
		}
	}
	return { ok: true, rows };
}

/** The export of the time entries, readable by parseTimeJson. Money stays in Rappen. */
export function buildTimeFile(
	projects: readonly Project[],
	tasks: readonly Task[],
	entries: readonly TimeEntry[]
): TimeFile {
	const taskById = new Map(tasks.map((task) => [task.id as string, task]));
	const usedProjects = new Set(entries.map((entry) => entry.projectId as string));
	const file: TimeFile = { groups: {}, tasks: {}, nodes: [] };

	for (const project of projects) {
		if (!usedProjects.has(project.id)) continue;
		file.groups[project.id] = {
			id: project.id,
			title: project.name,
			hourlyRate: project.hourlyRate
		};
		file.nodes.push({ id: project.id });
	}

	for (const entry of entries) {
		if (!file.groups[entry.projectId]) continue;
		const task = entry.taskId ? taskById.get(entry.taskId) : undefined;
		const id = task?.id ?? `${entry.projectId}-general`;
		let bucket = file.tasks[id];
		if (!bucket) {
			bucket = task
				? { id, title: task.name, records: [] }
				: { id, title: NO_TASK_TITLE, noTask: true, records: [] };
			file.tasks[id] = bucket;
			file.nodes.push({ id, parent: entry.projectId });
		}
		const timeless = !entry.startTime || !entry.endTime;
		const start = zurichInstant(isoDate(entry.date), entry.startTime ?? '00:00').getTime();
		bucket.records.push({
			start,
			end: start + entry.durationMinutes * 60_000,
			...(entry.description ? { description: entry.description } : {}),
			isBillable: entry.isBillable,
			...(timeless ? { durationOnly: true } : {})
		});
	}
	return file;
}
