import { createApiClient } from '$lib/api/client';
import type { Project } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch }) => {
	const api = createApiClient(fetch);
	// Without these lists only the statement or the project filter is missing; the rest still works.
	const [{ years }, projects] = await Promise.all([
		api
			.get<{ years: number[] }>('/reports/financial-statement/years')
			.catch(() => ({ years: [] as number[] })),
		api.get<Project[]>('/projects').catch(() => [] as Project[])
	]);
	return { years, projects };
};
