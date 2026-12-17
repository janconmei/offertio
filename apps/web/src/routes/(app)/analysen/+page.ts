import { createApiClient } from '$lib/api/client';
import type { AnalyticsReport } from '$lib/api/types';
import { parseFilters, parsePeriod, reportPath } from '$lib/analytics/period';
import { todayZurich } from '$lib/format';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url }) => {
	const api = createApiClient(fetch);
	const period = parsePeriod(url.searchParams, todayZurich());
	const filters = parseFilters(url.searchParams);
	const report = await api.get<AnalyticsReport>(reportPath(period, filters));
	return { report, period, filters };
};
