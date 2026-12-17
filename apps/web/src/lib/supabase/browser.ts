import { createBrowserClient } from '@supabase/ssr';
import { env } from '$env/dynamic/public';
import { authCookieName } from './cookie-name';

/** Browser client for sign-in only; all data goes through /api/v1. */
export function createSupabaseBrowserClient() {
	const url = env.PUBLIC_SUPABASE_URL;
	const anonKey = env.PUBLIC_SUPABASE_ANON_KEY;
	if (!url || !anonKey)
		throw new Error(
			'Supabase ist nicht konfiguriert (PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY).'
		);
	return createBrowserClient(url, anonKey, { cookieOptions: { name: authCookieName(url) } });
}
