import { error } from '@sveltejs/kit';
import { createApiClient } from '$lib/api/client';
import type { Project, Task, TimeEntry } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const api = createApiClient(fetch);
	const [projects, tasks, entries] = await Promise.all([
		api.get<Project[]>('/projects'),
		api.get<Task[]>(`/projects/${params.id}/tasks`),
		api.get<TimeEntry[]>(`/time-entries?projectId=${params.id}`)
	]);
	const project = projects.find((p) => p.id === params.id);
	const task = tasks.find((t) => t.id === params.taskId);
	if (!project || !task) error(404, 'Aufgabe nicht gefunden');
	return { project, task, tasks, entries: entries.filter((e) => e.taskId === task.id) };
};
