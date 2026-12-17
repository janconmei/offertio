import { createApiClient } from '$lib/api/client';
import type { Client } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => ({
	clients: await createApiClient(fetch).get<Client[]>('/clients'),
	preselectedClientId: url.searchParams.get('kunde'),
	preselectedType: url.searchParams.get('typ')
});
