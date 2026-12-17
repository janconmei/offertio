import { describe, expect, it } from 'vitest';
import type { Project, Task, TimeEntry } from '../time/project';
import { isTimeJson, parseTimeJson, buildTimeFile } from './time-json';

/** 2026-02-21 09:00 and 10:30 in Zurich. */
const NINE = Date.UTC(2026, 1, 21, 8, 0, 0);
const TEN_THIRTY = Date.UTC(2026, 1, 21, 9, 30, 0);

const file = (extra: object = {}) =>
	JSON.stringify({
		groups: { g1: { id: 'g1', title: 'Website', rate: { amount: 120.5, timeframe: 'hour' } } },
		tasks: { t1: { id: 't1', title: 'Konzept', records: [{ start: NINE, end: TEN_THIRTY }] } },
		nodes: [{ id: 'g1' }, { id: 't1', parent: 'g1' }],
		...extra
	});

const parsed = (text: string) => {
	const result = parseTimeJson(text);
	if (!result.ok) throw new Error(result.error);
	return result.rows;
};

describe('isTimeJson', () => {
	it('tells a JSON file from a CSV file', () => {
		expect(isTimeJson('  {"groups":{}}')).toBe(true);
		expect(isTimeJson('﻿{"groups":{}}')).toBe(true);
		expect(isTimeJson('Group,Task,Start Date\n')).toBe(false);
	});
});

describe('parseTimeJson', () => {
	it('reads each record as a time entry in Zurich time, with project, task and rate', () => {
		const [row] = parsed(file());
		expect(row).toMatchObject({
			row: 1,
			errors: [],
			label: 'Website / Konzept, 2026-02-21',
			input: { date: '2026-02-21', startTime: '09:00', endTime: '10:30', isBillable: true },
			target: { project: 'Website', task: 'Konzept', hourlyRate: 12050 }
		});
	});

	it('imports every group of the file, not only the first', () => {
		const rows = parsed(
			file({
				groups: { g1: { title: 'Website' }, g2: { title: 'Shop' } },
				tasks: {
					t1: { title: 'A', records: [{ start: NINE, end: TEN_THIRTY }] },
					t2: { title: 'B', records: [{ start: NINE, end: TEN_THIRTY }] }
				},
				nodes: [
					{ id: 't1', parent: 'g1' },
					{ id: 't2', parent: 'g2' }
				]
			})
		);
		expect(rows.map((r) => r.target?.project)).toEqual(['Website', 'Shop']);
		expect(rows.map((r) => r.row)).toEqual([1, 2]);
	});

	it('keeps the rate of the export in Rappen and leaves it out when unknown', () => {
		const withRappen = parsed(file({ groups: { g1: { title: 'Website', hourlyRate: 9000 } } }));
		expect(withRappen[0]?.target?.hourlyRate).toBe(9000);
		const without = parsed(file({ groups: { g1: { title: 'Website' } } }));
		expect(without[0]?.target).toEqual({ project: 'Website', task: 'Konzept' });
	});

	it('flags tasks without a group and impossible records, and keeps the rest', () => {
		const rows = parsed(
			file({
				tasks: {
					t1: {
						title: 'Konzept',
						records: [
							{ start: TEN_THIRTY, end: NINE },
							{ start: 12, end: 13 },
							{ start: NINE, end: TEN_THIRTY }
						]
					},
					t9: { title: 'Lose', records: [{ start: NINE, end: TEN_THIRTY }] }
				}
			})
		);
		expect(rows.map((r) => r.errors.length > 0)).toEqual([true, true, false, true]);
		expect(rows[3]?.errors[0]).toMatchObject({ column: 'group' });
	});

	it('refuses what cannot be a time file', () => {
		expect(parseTimeJson('{ kaputt')).toEqual({ ok: false, error: expect.any(String) });
		expect(parseTimeJson('[1,2]')).toEqual({ ok: false, error: expect.any(String) });
		const noGroups = parseTimeJson(JSON.stringify({ tasks: { t1: { title: 'A', records: [] } } }));
		expect(noGroups).toEqual({ ok: false, error: expect.stringContaining('Projekte') });
	});

	it('limits the number of records like a CSV file', () => {
		const records = Array.from({ length: 10_001 }, () => ({ start: NINE, end: TEN_THIRTY }));
		const result = parseTimeJson(file({ tasks: { t1: { title: 'A', records } } }));
		expect(result).toEqual({ ok: false, error: expect.stringContaining('zu viele') });
	});
});

describe('buildTimeFile', () => {
	const project = { id: 'p1', name: 'Website', hourlyRate: 15000 } as unknown as Project;
	const task = { id: 't1', projectId: 'p1', name: 'Konzept' } as unknown as Task;
	const entry = (overrides: Partial<TimeEntry>) =>
		({
			projectId: 'p1',
			taskId: 't1',
			date: '2026-02-21',
			startTime: '09:00',
			endTime: '10:30',
			durationMinutes: 90,
			description: 'Workshop',
			isBillable: true,
			...overrides
		}) as unknown as TimeEntry;

	it('writes groups, tasks and nodes with instants in Zurich time and Rappen rates', () => {
		const out = buildTimeFile([project], [task], [entry({})]);
		expect(out.groups['p1']).toEqual({ id: 'p1', title: 'Website', hourlyRate: 15000 });
		expect(out.tasks['t1']?.records).toEqual([
			{ start: NINE, end: TEN_THIRTY, description: 'Workshop', isBillable: true }
		]);
		expect(out.nodes).toEqual([{ id: 'p1' }, { id: 't1', parent: 'p1' }]);
	});

	it('leaves out projects without entries and collects entries without a task', () => {
		const other = { id: 'p2', name: 'Leer', hourlyRate: 0 } as unknown as Project;
		const out = buildTimeFile([project, other], [task], [entry({ taskId: null })]);
		expect(Object.keys(out.groups)).toEqual(['p1']);
		expect(Object.values(out.tasks).map((t) => t.title)).toEqual(['Allgemein']);
	});

	it('marks the bucket of entries without a task, a task of that name stays a task', () => {
		const named = { id: 't2', projectId: 'p1', name: 'Allgemein' } as unknown as Task;
		const out = buildTimeFile(
			[project],
			[named],
			[entry({ taskId: null }), entry({ taskId: 't2' as never })]
		);
		const rows = parsed(JSON.stringify(out));
		expect(rows[0]?.target).toEqual({ project: 'Website', task: '', hourlyRate: 15000 });
		expect(rows[0]?.label).toBe('Website, 2026-02-21');
		expect(rows[1]?.target).toEqual({ project: 'Website', task: 'Allgemein', hourlyRate: 15000 });
	});

	it('survives a round trip through the import, also for a duration without times', () => {
		const out = buildTimeFile(
			[project],
			[task],
			[
				entry({}),
				entry({
					startTime: null,
					endTime: null,
					durationMinutes: 45,
					description: null,
					isBillable: false
				})
			]
		);
		const rows = parsed(JSON.stringify(out));
		expect(rows[0]?.input).toEqual({
			date: '2026-02-21',
			startTime: '09:00',
			endTime: '10:30',
			description: 'Workshop',
			isBillable: true
		});
		expect(rows[1]?.input).toEqual({
			date: '2026-02-21',
			durationMinutes: 45,
			isBillable: false
		});
		expect(rows[0]?.target).toEqual({ project: 'Website', task: 'Konzept', hourlyRate: 15000 });
	});
});
