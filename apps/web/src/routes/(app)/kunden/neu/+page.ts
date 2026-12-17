import { createApiClient } from '$lib/api/client';
import type { Client } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = createApiClient(fetch);
	const clients = await api.get<Client[]>('/clients');
	return { tagSuggestions: [...new Set(clients.flatMap((c) => c.tags))].sort() };
};
