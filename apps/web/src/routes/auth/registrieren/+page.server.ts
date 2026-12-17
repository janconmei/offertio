import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

import { instance } from '$lib/server/instance-env';
import { safeNext } from '$lib/server/redirect';

export const load: PageServerLoad = ({ locals, url }) => {
	const next = safeNext(url.searchParams.get('next'));
	if (locals.user) redirect(303, next);
	if (instance().registration === 'closed') redirect(303, '/auth/login');
	return { next };
};
