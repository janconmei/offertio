/**
 * The session cookie's name. supabase-js derives it from the address it talks to; behind a
 * Docker network the server uses another address than the browser, so both sides name the
 * cookie after the public one. Same formula as supabase-js, so nobody is signed out.
 */
export function authCookieName(publicUrl: string): string {
	return `sb-${new URL(publicUrl).hostname.split('.')[0]}-auth-token`;
}
