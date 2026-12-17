import { redirect } from '@sveltejs/kit';
import { emailLinkType } from '$lib/server/auth-links';
import { safeNext } from '$lib/server/redirect';
import { createAuthClient } from '$lib/server/supabase';
import type { RequestHandler } from './$types';

/**
 * Links that start outside this browser, above all invitations: /auth/callback needs the
 * PKCE verifier of the browser that asked, and nobody asked for an invitation. The mail
 * carries a one-time token instead, which Supabase exchanges for a session.
 */
export const GET: RequestHandler = async ({ url, cookies }) => {
	const token_hash = url.searchParams.get('token_hash');
	const type = emailLinkType(url.searchParams.get('type'));
	if (token_hash && type) {
		const { error } = await createAuthClient(cookies).auth.verifyOtp({ token_hash, type });
		if (!error) redirect(303, safeNext(url.searchParams.get('next')));
	}
	redirect(303, '/auth/login?error=link');
};
