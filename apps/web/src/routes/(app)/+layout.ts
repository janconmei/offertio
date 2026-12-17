import { createApiClient } from '$lib/api/client';
import { readRunningTimer } from '$lib/time/timer';
import { readTrashCount } from '$lib/trash';
import type { LayoutLoad } from './$types';

/**
 * Uses neither `url` nor `params`, so SvelteKit reruns it only on invalidation: cached
 * reads of the running timer and the trash count, not one per navigation or hover.
 */
export const load: LayoutLoad = async ({ data, fetch, depends }) => {
	depends('app:timer');
	depends('app:trash');
	const api = createApiClient(fetch);
	const [running, trashCount] = await Promise.all([readRunningTimer(api), readTrashCount(api)]);
	return { ...data, running, trashCount };
};
