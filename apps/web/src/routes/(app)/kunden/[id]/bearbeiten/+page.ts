import { error } from '@sveltejs/kit';
import { ApiError, createApiClient } from '$lib/api/client';
import type { Client } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	try {
		const api = createApiClient(fetch);
		const [client, clients] = await Promise.all([
			api.get<Client>(`/clients/${params.id}`),
			api.get<Client[]>('/clients')
		]);
		return { client, tagSuggestions: [...new Set(clients.flatMap((c) => c.tags))].sort() };
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) error(404, 'Kunde nicht gefunden');
		throw e;
	}
};
