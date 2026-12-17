import { createApiClient } from '$lib/api/client';
import type { Client, PipelineWithDocuments, Project, TrashView } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = createApiClient(fetch);
	const [trash, pipelines, clients, projects] = await Promise.all([
		api.get<TrashView>('/trash'),
		api.get<PipelineWithDocuments[]>('/pipelines?includeArchived=true'),
		api.get<Client[]>('/clients?includeDeleted=true'),
		api.get<Project[]>('/projects')
	]);
	return {
		trash,
		// Trashed parents count too: restoring a child needs to name the parent it depends on.
		pipelineTitles: Object.fromEntries(
			[...pipelines.map((p) => p.pipeline), ...trash.pipelines].map((p) => [p.id, p.title])
		),
		clientNames: Object.fromEntries(clients.map((c) => [c.id, c.name])),
		projectNames: Object.fromEntries([...projects, ...trash.projects].map((p) => [p.id, p.name]))
	};
};
