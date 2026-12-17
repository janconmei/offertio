import type { Project, YearStatisticsRow } from '$lib/api/types';

export type ProjectStatus = 'all' | 'active' | 'inactive';

export const MONTH_LABELS = [
	'Jan',
	'Feb',
	'Mär',
	'Apr',
	'Mai',
	'Jun',
	'Jul',
	'Aug',
	'Sep',
	'Okt',
	'Nov',
	'Dez'
];

export interface YearStatsFilter {
	/** Client id; everything when left out. */
	clientId?: string | undefined;
	status?: ProjectStatus | undefined;
}

export interface MonthTotal {
	month: number;
	minutes: number;
	/** In Rappen. */
	value: number;
	entryCount: number;
}

function matches(project: Project, filter: YearStatsFilter): boolean {
	if (filter.clientId && project.clientId !== filter.clientId) return false;
	if (filter.status === 'active') return project.isActive;
	if (filter.status === 'inactive') return !project.isActive;
	return true;
}

/** The API's rows summed per month, January to December, under the chosen filter. */
export function monthTotals(
	rows: readonly YearStatisticsRow[],
	projects: readonly Project[],
	filter: YearStatsFilter = {}
): MonthTotal[] {
	const shown = new Set(projects.filter((p) => matches(p, filter)).map((p) => p.id));
	const totals = Array.from({ length: 12 }, (_, i) => ({
		month: i + 1,
		minutes: 0,
		value: 0,
		entryCount: 0
	}));
	for (const row of rows) {
		const total = totals[row.month - 1];
		if (!total || !shown.has(row.projectId)) continue;
		total.minutes += row.minutes;
		total.value += row.value;
		total.entryCount += row.entryCount;
	}
	return totals;
}

/** Active projects with the most recorded time, for one-tap starts on the phone. */
export function quickStartProjects(
	rows: readonly YearStatisticsRow[],
	projects: readonly Project[],
	limit = 3
): Project[] {
	const minutes = new Map<string, number>();
	for (const row of rows)
		minutes.set(row.projectId, (minutes.get(row.projectId) ?? 0) + row.minutes);
	return projects
		.filter((p) => p.isActive && (minutes.get(p.id) ?? 0) > 0)
		.sort((a, b) => (minutes.get(b.id) ?? 0) - (minutes.get(a.id) ?? 0))
		.slice(0, limit);
}

export function clientsOfProjects<C extends { id: string }>(
	clients: readonly C[],
	projects: readonly Pick<Project, 'clientId'>[]
): C[] {
	const ids = new Set(projects.map((p) => p.clientId));
	return clients.filter((c) => ids.has(c.id));
}
