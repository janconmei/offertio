import type { ApiClient } from '$lib/api/client';

/** A failed read must not take every page down: the badge is simply not shown. */
export async function readTrashCount(api: ApiClient): Promise<number> {
	try {
		return (await api.get<{ count: number }>('/trash/count')).count;
	} catch {
		return 0;
	}
}

/** Badge text; the small one on the collapsed navigation has room for one digit. */
export function trashBadge(count: number, limit: 9 | 99): string {
	return count > limit ? `${limit}+` : String(count);
}
