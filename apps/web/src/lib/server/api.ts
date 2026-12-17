import { createApi, type Api, type ApiDependencies } from '@offertio/api';
import {
	createSupabaseContext,
	createV2Client,
	resolveScope,
	type Scope,
	type Uuid
} from '@offertio/adapter-supabase';
import type { RequestEvent } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { devDependencies, devInMemoryEnabled } from './dev-mode';
import { webMailer } from './mail';
import { cachedScope, rememberScope } from './session-cache';
import { LIMITS, allow } from './rate-limit';
import { instance } from './instance-env';
import { isSweepRequest, routedPath } from './sweep-guard';
import { supabaseConfig } from './supabase';

/**
 * Wires the HTTP API into this host. The Hono app is built once per process; what
 * changes per request is the caller: hooks.server.ts has already verified the user
 * with Supabase Auth, so here the session only yields the access token, which turns
 * into a schema-v2 client under that user's RLS. Nothing is cached across users.
 */
const verifiedRequests = new WeakMap<
	Request,
	{ userId: string; accessToken: string; email: string | null }
>();
let supabaseApp: Api | null = null;
let devApp: Promise<Api> | null = null;

export async function handleApiRequest(event: RequestEvent): Promise<Response> {
	if (devInMemoryEnabled()) {
		devApp ??= devDependencies().then((deps) => createApi(deps));
		return (await devApp).fetch(event.request);
	}
	const pathname = routedPath(event.request.url);
	if (isSweepRequest(event.request.method, pathname) && !instance().sweep)
		return Response.json({ expensesCreated: 0, offersExpired: 0 });
	const user = event.locals?.user ?? null;
	const accessToken = event.locals?.accessToken ?? null;
	if (user && accessToken)
		verifiedRequests.set(event.request, {
			userId: user.id,
			accessToken,
			email: user.email ?? null
		});
	if (user) {
		const limited = rateLimited(user.id, event.request.method, pathname);
		if (limited) return limited;
	}
	supabaseApp ??= createApi(supabaseDependencies());
	if (process.env['OFFERTIO_TRACE'] === '1') {
		const started = performance.now();
		const response = await supabaseApp.fetch(event.request);
		const url = new URL(event.request.url);
		console.log(
			`[api] ${event.request.method} ${url.pathname}${url.search} ${response.status} ${Math.round(performance.now() - started)}ms`
		);
		return response;
	}
	return supabaseApp.fetch(event.request);
}

/** Buckets per user: uploads, PDF rendering and mutations each have their own. */
function rateLimited(userId: string, method: string, pathname: string): Response | null {
	const kind = rateLimitKind(method, pathname);
	if (!kind) return null;
	if (allow(`${kind}:${userId}`, LIMITS[kind])) return null;
	return new Response(
		JSON.stringify({
			code: 'rate_limited',
			message: 'Too many requests',
			details: { hint: 'Zu viele Anfragen in kurzer Zeit. Bitte kurz warten.' }
		}),
		{ status: 429, headers: { 'content-type': 'application/json', 'retry-after': '10' } }
	);
}

/** Which bucket a request belongs to; reads other than PDF rendering are not limited. */
export function rateLimitKind(method: string, pathname: string): keyof typeof LIMITS | null {
	if (method === 'POST' && pathname.endsWith('/feedback')) return 'feedback';
	if (method === 'POST' && pathname.endsWith('/send')) return 'mail';
	if (method === 'PUT' && /\/(logo|receipt)$/.test(pathname)) return 'upload';
	if (method === 'GET' && /\/(pdf|receipt|sample-pdf)$/.test(pathname)) return 'pdf';
	if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') return 'mutation';
	return null;
}

function supabaseDependencies(): ApiDependencies {
	// The scope object is created per request, so it can carry the token to context().
	const tokens = new WeakMap<Scope, string>();
	// One membership lookup (and bootstrap) per user at a time: the first page view fires
	// several API calls before the scope cache is warm.
	const inFlight = new Map<string, Promise<Scope | null>>();
	return {
		feedback: {
			recipient: () => env.FEEDBACK_TO || null,
			senderEmail: (request) => verifiedRequests.get(request)?.email ?? null
		},
		authenticate: async (request): Promise<Scope | null> => {
			const verified = verifiedRequests.get(request);
			if (!verified) return null;
			const { accessToken } = verified;
			// Membership rarely changes; one lookup per user every few minutes.
			const remembered = cachedScope<Scope>(verified.userId);
			let scope: Scope | null;
			if (remembered) {
				scope = { ...remembered };
			} else {
				let pending = inFlight.get(verified.userId);
				if (!pending) {
					pending = resolveScope(
						createV2Client({
							url: supabaseConfig().url,
							key: supabaseConfig().anonKey,
							accessToken
						}),
						verified.userId as Uuid
					).finally(() => inFlight.delete(verified.userId));
					inFlight.set(verified.userId, pending);
				}
				const resolved = await pending;
				scope = resolved ? { ...resolved } : null;
			}
			if (scope) {
				if (!remembered) rememberScope(verified.userId, scope);
				tokens.set(scope, accessToken);
			}
			return scope;
		},
		context: (scope) => {
			const accessToken = tokens.get(scope);
			if (!accessToken) throw new Error('context requested before authentication');
			return createSupabaseContext(
				createV2Client({ url: supabaseConfig().url, key: supabaseConfig().anonKey, accessToken }),
				{
					mail: webMailer()
				}
			);
		}
	};
}
