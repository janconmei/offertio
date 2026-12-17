import { createApiClient } from '$lib/api/client';
import type { Client, Project, Task, TimeEntry } from '$lib/api/types';
import type { PageLoad } from './$types';

// The database caps a response at 1000 rows and the list is sorted newest first, so at
// that size the oldest entries would silently be missing from the budget figures.
const ROW_LIMIT = 1000;

export const load: PageLoad = async ({ fetch }) => {
	const api = createApiClient(fetch);
	const [projects, clients, tasks, firstPage] = await Promise.all([
		api.get<Project[]>('/projects'),
		api.get<Client[]>('/clients'),
		api.get<Task[]>('/tasks'),
		api.get<TimeEntry[]>('/time-entries?from=2000-01-01&to=2999-12-31')
	]);
	const entries =
		firstPage.length < ROW_LIMIT
			? firstPage
			: (
					await Promise.all(
						projects.map((p) => api.get<TimeEntry[]>(`/time-entries?projectId=${p.id}`))
					)
				).flat();

	const minutesByProject: Record<string, number> = {};
	const minutesByTask: Record<string, number> = {};
	for (const entry of entries) {
		minutesByProject[entry.projectId] =
			(minutesByProject[entry.projectId] ?? 0) + entry.durationMinutes;
		if (entry.taskId)
			minutesByTask[entry.taskId] = (minutesByTask[entry.taskId] ?? 0) + entry.durationMinutes;
	}
	const taskLists = projects.map((p) => [p.id, tasks.filter((t) => t.projectId === p.id)] as const);
	return {
		projects,
		clients,
		tasksByProject: Object.fromEntries(taskLists),
		minutesByProject,
		minutesByTask
	};
};
