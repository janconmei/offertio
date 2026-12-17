import type { RequestHandler } from './$types';

/** For container health checks: the server answers. Says nothing about the database. */
export const GET: RequestHandler = () =>
	new Response('ok', { headers: { 'cache-control': 'no-store' } });
