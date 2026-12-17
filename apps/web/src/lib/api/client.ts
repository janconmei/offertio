import { browser } from '$app/environment';
import { goto } from '$app/navigation';

/**
 * The web app is a client of /api/v1 like any other. This is the only place that
 * knows how to talk to it: JSON in and out, errors as ApiError.
 */
export interface ApiErrorBody {
	code: string;
	message: string;
	details?: Record<string, unknown>;
}

export class ApiError extends Error {
	constructor(
		readonly status: number,
		readonly body: ApiErrorBody
	) {
		super(body.message);
		this.name = 'ApiError';
	}

	/**
	 * German, user-facing text. The core may attach `details.hint` (German) or
	 * `details.problems` (German list); validation issues name the field.
	 */
	get userMessage(): string {
		const hint = this.body.details?.['hint'];
		if (typeof hint === 'string' && hint) return hint;
		const problems = this.body.details?.['problems'];
		if (Array.isArray(problems) && problems.length > 0) return problems.join(', ');
		const issues = this.body.details?.['issues'];
		if (Array.isArray(issues) && issues.length > 0) {
			const fields = issues
				.map((i) => (i as { path?: unknown[] | string }).path)
				.map((p) => (Array.isArray(p) ? p.join('.') : String(p ?? '')))
				.filter(Boolean);
			if (fields.length > 0)
				return `${MESSAGES_DE['validation']} Betroffen: ${[...new Set(fields)].join(', ')}.`;
		}
		return MESSAGES_DE[this.body.code] ?? 'Da ist etwas schiefgelaufen.';
	}
}

const MESSAGES_DE: Record<string, string> = {
	validation: 'Die Eingaben sind unvollständig oder ungültig.',
	not_found: 'Der Eintrag wurde nicht gefunden.',
	forbidden: 'Dafür fehlt dir die Berechtigung.',
	conflict: 'Das ist in diesem Zustand nicht möglich.',
	invalid_transition: 'Dieser Schritt ist im aktuellen Status nicht möglich.',
	immutable: 'Finalisierte Dokumente lassen sich nicht mehr ändern.',
	precondition_failed: 'Dafür fehlen noch Angaben.',
	unauthenticated: 'Bitte melde dich erneut an.',
	internal: 'Ein unerwarteter Fehler ist aufgetreten. Bitte versuche es nochmals.'
};

type Fetch = typeof fetch;

/**
 * Browser-side cache for GET responses: navigating back and forth shows data
 * at once instead of a round trip per page. Any mutation through this client
 * clears it; entries expire after a short while anyway. Never used on the
 * server, where a module-level cache would leak between users.
 */
const CACHE_TTL_MS = 30_000;
const CACHE_MAX_ENTRIES = 200;
const responseCache = new Map<string, { data: unknown; at: number }>();
/** Bumped on every mutation; a GET started before the bump must not repopulate the cache. */
let generation = 0;

/** Mutations carry this header; the API refuses mutating requests without it (CSRF belt and braces). */
export const CLIENT_HEADER = { 'x-requested-with': 'offertio' } as const;

export function clearApiCache(): void {
	responseCache.clear();
	generation += 1;
}

/** Changes with every write through this client (and every cache reset). */
export function apiGeneration(): number {
	return generation;
}

/** One path only, when a single value may have changed elsewhere. */
export function forgetCached(path: string): void {
	responseCache.delete(path);
}

function cachedGet(path: string): unknown | undefined {
	if (!browser) return undefined;
	const entry = responseCache.get(path);
	if (!entry) return undefined;
	if (Date.now() - entry.at > CACHE_TTL_MS) {
		responseCache.delete(path);
		return undefined;
	}
	return entry.data;
}

function remember(path: string, data: unknown): void {
	if (responseCache.size >= CACHE_MAX_ENTRIES) {
		const now = Date.now();
		for (const [key, entry] of responseCache) {
			if (now - entry.at > CACHE_TTL_MS) responseCache.delete(key);
		}
		if (responseCache.size >= CACHE_MAX_ENTRIES)
			responseCache.delete(responseCache.keys().next().value as string);
	}
	responseCache.set(path, { data, at: Date.now() });
}

/** A session that ended elsewhere: back to the login, keeping the current page as target. */
function onUnauthenticated(): void {
	if (!browser) return;
	const next = typeof location === 'undefined' ? '/' : `${location.pathname}${location.search}`;
	void goto(`/auth/login?next=${encodeURIComponent(next)}`, { replaceState: true });
}

export interface ApiClient {
	get<T>(path: string): Promise<T>;
	post<T>(path: string, body?: unknown): Promise<T>;
	patch<T>(path: string, body: unknown): Promise<T>;
	put<T>(path: string, body: unknown): Promise<T>;
	delete<T>(path: string): Promise<T>;
}

/** Pass SvelteKit's `fetch` from load functions so server loads carry the cookies along. */
export function createApiClient(fetchImpl: Fetch = fetch): ApiClient {
	async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
		const init: RequestInit = { method };
		const headers: Record<string, string> = method === 'GET' ? {} : { ...CLIENT_HEADER };
		if (body !== undefined) {
			headers['content-type'] = 'application/json';
			init.body = JSON.stringify(body);
		}
		init.headers = headers;
		const response = await fetchImpl(`/api/v1${path}`, init);
		if (response.status === 204) return undefined as T;
		const text = await response.text();
		const data = text ? (JSON.parse(text) as unknown) : null;
		if (!response.ok) {
			if (response.status === 401) onUnauthenticated();
			const errorBody = (data as ApiErrorBody | null) ?? {
				code: 'unknown',
				message: response.statusText
			};
			throw new ApiError(response.status, errorBody);
		}
		return data as T;
	}
	const mutate = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
		clearApiCache();
		try {
			return await request<T>(method, path, body);
		} finally {
			// A GET that ran during the write may hold the old state.
			clearApiCache();
		}
	};
	return {
		get: async <T>(path: string): Promise<T> => {
			const hit = cachedGet(path);
			if (hit !== undefined) return hit as T;
			const startedAt = generation;
			const data = await request<T>('GET', path);
			if (browser && startedAt === generation) remember(path, data);
			return data;
		},
		post: (path, body) => mutate('POST', path, body ?? {}),
		patch: (path, body) => mutate('PATCH', path, body),
		put: (path, body) => mutate('PUT', path, body),
		delete: (path) => mutate('DELETE', path)
	};
}

export const api = createApiClient();
