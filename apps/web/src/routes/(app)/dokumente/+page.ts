import { createApiClient } from '$lib/api/client';
import type { Client, PipelineWithDocuments } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const api = createApiClient(fetch);
	const includeArchived = url.searchParams.get('archiv') === '1';
	const [pipelines, clients] = await Promise.all([
		api.get<PipelineWithDocuments[]>(`/pipelines?includeArchived=${includeArchived}`),
		api.get<Client[]>('/clients?includeDeleted=true')
	]);
	return { pipelines, clients, includeArchived };
};
