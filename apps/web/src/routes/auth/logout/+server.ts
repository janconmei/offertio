import { redirect } from '@sveltejs/kit';
import { createAuthClient } from '$lib/server/supabase';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ cookies }) => {
	const auth = createAuthClient(cookies);
	await auth.auth.signOut();
	redirect(303, '/auth/login');
};
