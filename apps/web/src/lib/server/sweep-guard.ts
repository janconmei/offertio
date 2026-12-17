/**
 * The path as the router reads it: Hono decodes before matching, so a check on the raw path
 * would miss `/swee%70`.
 */
export function routedPath(url: string): string {
	const { pathname } = new URL(url);
	try {
		return decodeURI(pathname);
	} catch {
		return pathname;
	}
}

/**
 * The daily run writes on its own, so an instance can switch it off (OFFERTIO_SWEEP): a
 * staging or local server on the production database must not change that data.
 */
export function isSweepRequest(method: string, pathname: string): boolean {
	return method === 'POST' && pathname.endsWith('/maintenance/sweep');
}
