import { redirect } from '@sveltejs/kit';
import { createAuthClient } from '$lib/server/supabase';
import { callbackFailure } from '$lib/server/auth-links';
import { safeNext } from '$lib/server/redirect';
import type { RequestHandler } from './$types';

/** Magic link and OAuth land here with a code; exchange it for a session cookie. */
export const GET: RequestHandler = async ({ url, cookies }) => {
	const code = url.searchParams.get('code');
	const target = safeNext(url.searchParams.get('next'));
	if (code) {
		const auth = createAuthClient(cookies);
		const { error } = await auth.auth.exchangeCodeForSession(code);
		if (!error) redirect(303, target);
	}
	redirect(303, `/auth/login?error=${callbackFailure(url.searchParams)}`);
};
