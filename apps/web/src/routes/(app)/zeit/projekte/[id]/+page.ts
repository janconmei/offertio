import { error } from '@sveltejs/kit';
import { createApiClient } from '$lib/api/client';
import type { Client, Project, Task, TimeEntry } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const api = createApiClient(fetch);
	const projects = await api.get<Project[]>('/projects');
	const project = projects.find((p) => p.id === params.id);
	if (!project) error(404, 'Projekt nicht gefunden');
	const [tasks, entries, clients] = await Promise.all([
		api.get<Task[]>(`/projects/${project.id}/tasks`),
		api.get<TimeEntry[]>(`/time-entries?projectId=${project.id}`),
		api.get<Client[]>('/clients')
	]);
	return { project, tasks, entries, clients };
};
