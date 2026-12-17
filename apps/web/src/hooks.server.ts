import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit';
import { errorMessage } from '$lib/error-message';
import { instance } from '$lib/server/instance-env';
import { DEV_USER, devInMemoryEnabled } from '$lib/server/dev-mode';
import { createAuthClient, hasAuthCookie } from '$lib/server/supabase';
import { webMailer } from '$lib/server/mail';
import { protectResponse } from '$lib/server/response-headers';
import { cachedUser, rememberUser } from '$lib/server/session-cache';

/** A wrong setting stops the server at the start, not the first visitor. */
export const init: ServerInit = () => {
	instance();
	webMailer();
};

/** Replaces the default logging, so unexpected errors are logged here; 404s from bots are not. */
export const handleError: HandleServerError = ({ error, status }) => {
	if (status !== 404) console.error(error);
	return { message: errorMessage(error, status) };
};

/**
 * Keeps the Supabase session cookies fresh and exposes the verified user to
 * server loads. Data access still goes through the API with the user's token.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.user = null;
	event.locals.accessToken = null;
	if (devInMemoryEnabled()) {
		event.locals.user = DEV_USER;
	} else if (hasAuthCookie(event.cookies)) {
		const auth = createAuthClient(event.cookies);
		const {
			data: { session }
		} = await auth.auth.getSession();
		const token = session?.access_token;
		event.locals.accessToken = token ?? null;
		const cached = token ? cachedUser(token) : null;
		if (cached) {
			event.locals.user = cached;
		} else {
			// Verified with Auth, never trusted from the cookie alone; then cached for a minute.
			const {
				data: { user }
			} = await auth.auth.getUser();
			if (user) {
				event.locals.user = { id: user.id, email: user.email ?? null };
				if (token) rememberUser(token, event.locals.user);
			}
		}
	}
	const response = await resolve(event, {
		filterSerializedResponseHeaders: (name) =>
			name === 'content-range' || name === 'x-supabase-api-version'
	});
	return protectResponse(response);
};
