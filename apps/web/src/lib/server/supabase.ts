import { createServerClient } from '@supabase/ssr';
import type { Cookies } from '@sveltejs/kit';
import { env as privateEnv } from '$env/dynamic/private';
import { env } from '$env/dynamic/public';
import { authCookieName } from '$lib/supabase/cookie-name';

/**
 * Read at runtime so builds and tests do not need a configured project. `url` is the address
 * the server uses: SUPABASE_INTERNAL_URL inside a Docker network, otherwise the public one.
 */
export function supabaseConfig(): { url: string; anonKey: string; cookieName: string } {
	const url = env.PUBLIC_SUPABASE_URL;
	const anonKey = env.PUBLIC_SUPABASE_ANON_KEY;
	if (!url || !anonKey) {
		throw new Error(
			'PUBLIC_SUPABASE_URL and PUBLIC_SUPABASE_ANON_KEY must be set (see apps/web/.env.example)'
		);
	}
	return {
		url: privateEnv.SUPABASE_INTERNAL_URL || url,
		anonKey,
		cookieName: authCookieName(url)
	};
}

/**
 * Auth-only Supabase client for the request (cookies via @supabase/ssr). Data access
 * never goes through this client: the API builds a schema-v2 client with the
 * user's access token instead (see api.ts).
 */
export function createAuthClient(cookies: Cookies) {
	const { url, anonKey, cookieName } = supabaseConfig();
	return createServerClient(url, anonKey, {
		cookieOptions: { name: cookieName },
		cookies: {
			getAll: () => cookies.getAll(),
			setAll: (toSet) => {
				for (const { name, value, options } of toSet)
					cookies.set(name, value, { ...options, path: '/' });
			}
		}
	});
}

export function hasAuthCookie(cookies: Cookies): boolean {
	return cookies.getAll().some((c) => c.name.startsWith('sb-'));
}

/**
 * The access token of the cookie session. Does not verify the user; callers rely on
 * hooks.server.ts having done so with getUser() for this request. Refreshes the
 * token when it expired (then the fresh cookies go back to the browser).
 */
export async function readAccessToken(cookies: Cookies): Promise<string | null> {
	if (!hasAuthCookie(cookies)) return null;
	const auth = createAuthClient(cookies);
	const {
		data: { session }
	} = await auth.auth.getSession();
	return session?.access_token ?? null;
}
