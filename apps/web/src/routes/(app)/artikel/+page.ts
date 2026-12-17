import { createApiClient } from '$lib/api/client';
import type { CatalogItem } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => ({
	items: await createApiClient(fetch).get<CatalogItem[]>('/catalog-items?includeInactive=true')
});
