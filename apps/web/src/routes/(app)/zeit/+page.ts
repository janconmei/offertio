import { createApiClient } from '$lib/api/client';
import type { Client, Project, Task, TimeEntry, TimeYearStatistics } from '$lib/api/types';
import { monthRange, todayZurich } from '$lib/format';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const api = createApiClient(fetch);
	const month = monthRange(url.searchParams.get('monat') ?? todayZurich());
	const [entries, projects, tasks, yearStats, clients] = await Promise.all([
		api.get<TimeEntry[]>(`/time-entries?from=${month.from}&to=${month.to}`),
		api.get<Project[]>('/projects'),
		api.get<Task[]>('/tasks'),
		api.get<TimeYearStatistics>(`/time-statistics/${month.from.slice(0, 4)}`),
		api.get<Client[]>('/clients')
	]);
	const taskLists = projects.map((p) => [p.id, tasks.filter((t) => t.projectId === p.id)] as const);
	return {
		entries,
		projects,
		tasksByProject: Object.fromEntries(taskLists),
		month,
		yearStats,
		clients
	};
};
