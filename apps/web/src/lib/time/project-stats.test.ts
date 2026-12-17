import { describe, expect, it } from 'vitest';
import type { Project, Task, TimeEntry } from '$lib/api/types';
import { minutesPerDay, projectStats } from './project-stats';

const project = { hourlyRate: 15000, budgetHours: 10 } as Project;
const tasks = [
	{ id: 'a', isCompleted: false },
	{ id: 'b', isCompleted: true }
] as Task[];
const entry = (date: string, durationMinutes: number, taskId: string | null, isBillable = true) =>
	({ date, durationMinutes, taskId, isBillable }) as TimeEntry;

describe('projectStats', () => {
	const entries = [
		entry('2026-03-01', 90, 'a'),
		entry('2026-03-01', 30, null, false),
		entry('2026-03-02', 60, 'a')
	];

	it('sums minutes, days and open tasks', () => {
		const stats = projectStats(project, tasks, entries);
		expect(stats.totalMinutes).toBe(180);
		expect(stats.activeDays).toBe(2);
		expect(stats.avgMinutesPerDay).toBe(90);
		expect(stats.openTasks).toBe(1);
		expect(stats.minutesByTask).toEqual({ a: 150 });
	});

	it('values the time in integer Rappen at the project rate', () => {
		expect(projectStats(project, tasks, entries).value).toBe(45000);
		const odd = projectStats({ ...project, hourlyRate: 12345 }, tasks, [
			entry('2026-03-01', 7, 'a')
		]);
		expect(Number.isInteger(odd.value)).toBe(true);
	});

	it('reports budget use only with a budget', () => {
		expect(projectStats(project, tasks, entries).budgetPercent).toBe(30);
		expect(
			projectStats({ ...project, budgetHours: null }, tasks, entries).budgetPercent
		).toBeNull();
	});

	it('copes with a project without entries', () => {
		const stats = projectStats(project, [], []);
		expect(stats).toMatchObject({ totalMinutes: 0, activeDays: 0, avgMinutesPerDay: 0, value: 0 });
	});
});

describe('minutesPerDay', () => {
	it('lists the latest days with time, oldest first', () => {
		const result = minutesPerDay([
			entry('2026-03-02', 60, null),
			entry('2026-02-28', 15, null),
			entry('2026-03-02', 30, null)
		]);
		expect(result).toEqual({ labels: ['28.2', '2.3'], minutes: [15, 90] });
	});

	it('keeps only the given number of days', () => {
		const entries = ['2026-03-01', '2026-03-02', '2026-03-03'].map((d) => entry(d, 10, null));
		expect(minutesPerDay(entries, 2).labels).toEqual(['2.3', '3.3']);
	});
});
