import { createHash } from 'node:crypto';

/**
 * Short-lived, per-process caches so one page view (several API calls, each a
 * SvelteKit sub-request) verifies the session with Supabase Auth once instead of
 * once per call. Keys are hashes of the access token: a new token (refresh,
 * re-login) is a new entry, a signed-out token simply expires.
 */
interface Entry<T> {
	value: T;
	until: number;
}

const USER_TTL_MS = 60_000;
const SCOPE_TTL_MS = 5 * 60_000;
const ONBOARDED_TTL_MS = 24 * 60 * 60_000;
const MAX_ENTRIES = 500;

const users = new Map<string, Entry<{ id: string; email: string | null }>>();
const scopes = new Map<string, Entry<unknown>>();
const onboarded = new Map<string, Entry<true>>();

function tokenKey(accessToken: string): string {
	return createHash('sha256').update(accessToken).digest('hex');
}

function read<T>(map: Map<string, Entry<T>>, key: string): T | null {
	const entry = map.get(key);
	if (!entry) return null;
	if (entry.until < Date.now()) {
		map.delete(key);
		return null;
	}
	return entry.value;
}

function write<T>(map: Map<string, Entry<T>>, key: string, value: T, ttl: number): void {
	if (map.size >= MAX_ENTRIES) map.delete(map.keys().next().value as string);
	map.set(key, { value, until: Date.now() + ttl });
}

export function cachedUser(accessToken: string) {
	return read(users, tokenKey(accessToken));
}

export function rememberUser(accessToken: string, user: { id: string; email: string | null }) {
	write(users, tokenKey(accessToken), user, USER_TTL_MS);
}

export function cachedScope<T>(userId: string): T | null {
	return read(scopes, userId) as T | null;
}

export function rememberScope<T>(userId: string, scope: T) {
	write(scopes, userId, scope, SCOPE_TTL_MS);
}

/** Past onboarding stays past onboarding, so a page view skips the read for it. */
export function cachedOnboarded(userId: string): boolean {
	return read(onboarded, userId) === true;
}

export function rememberOnboarded(userId: string) {
	write(onboarded, userId, true as const, ONBOARDED_TTL_MS);
}

/** For tests. */
export function clearSessionCache() {
	users.clear();
	scopes.clear();
	onboarded.clear();
}
