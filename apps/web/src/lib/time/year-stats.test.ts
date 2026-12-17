import { describe, expect, it } from 'vitest';
import type { Project, YearStatisticsRow } from '$lib/api/types';
import { clientsOfProjects, monthTotals, quickStartProjects } from './year-stats';

function project(id: string, over: Partial<Project> = {}): Project {
	return { id, name: id, clientId: null, isActive: true, hourlyRate: 10_000, ...over } as Project;
}
const row = (
	projectId: string,
	month: number,
	minutes: number,
	value = minutes * 100
): YearStatisticsRow => ({ projectId, month, minutes, value, entryCount: 1 });

describe('monthTotals', () => {
	const projects = [
		project('a', { clientId: 'k1' }),
		project('b', { clientId: 'k2', isActive: false })
	];
	const rows = [row('a', 1, 60), row('a', 12, 30), row('b', 1, 15)];

	it('always answers twelve months, adding projects up', () => {
		const totals = monthTotals(rows, projects);
		expect(totals).toHaveLength(12);
		expect(totals[0]).toEqual({ month: 1, minutes: 75, value: 7500, entryCount: 2 });
		expect(totals[1]).toEqual({ month: 2, minutes: 0, value: 0, entryCount: 0 });
		expect(totals[11]?.minutes).toBe(30);
	});

	it('filters by client', () => {
		expect(monthTotals(rows, projects, { clientId: 'k2' })[0]?.minutes).toBe(15);
	});

	it('filters by active and inactive projects', () => {
		expect(monthTotals(rows, projects, { status: 'active' })[0]?.minutes).toBe(60);
		expect(monthTotals(rows, projects, { status: 'inactive' })[0]?.minutes).toBe(15);
	});

	it('ignores rows of projects it does not know', () => {
		expect(monthTotals([row('x', 3, 60)], projects)[2]?.minutes).toBe(0);
	});
});

describe('quickStartProjects', () => {
	it('picks the active projects with the most time, at most three', () => {
		const projects = ['a', 'b', 'c', 'd'].map((id) => project(id));
		const rows = [
			row('a', 1, 10),
			row('b', 1, 40),
			row('b', 2, 10),
			row('c', 1, 30),
			row('d', 1, 20)
		];
		expect(quickStartProjects(rows, projects).map((p) => p.id)).toEqual(['b', 'c', 'd']);
	});

	it('leaves out inactive projects and those without time', () => {
		const projects = [project('a', { isActive: false }), project('b'), project('c')];
		expect(
			quickStartProjects([row('a', 1, 90), row('b', 1, 5)], projects).map((p) => p.id)
		).toEqual(['b']);
	});
});

describe('clientsOfProjects', () => {
	it('offers only clients that have a project', () => {
		const clients = [
			{ id: 'k1', name: 'Eins' },
			{ id: 'k2', name: 'Zwei' }
		];
		expect(clientsOfProjects(clients, [project('a', { clientId: 'k2' })])).toEqual([clients[1]]);
	});
});
