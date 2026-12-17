import { createApiClient } from '$lib/api/client';
import type { Client, Payment, PipelineWithDocuments } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = createApiClient(fetch);
	// Archived pipelines included: archiving must not lower a client's revenue.
	const [clients, pipelines, payments] = await Promise.all([
		api.get<Client[]>('/clients'),
		api.get<PipelineWithDocuments[]>('/pipelines?includeArchived=true'),
		api.get<Payment[]>('/payments')
	]);
	return { clients, pipelines, payments };
};
