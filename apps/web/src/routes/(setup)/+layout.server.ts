import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

/** The wizard stands outside the app shell but needs a signed-in user like everything in it. */
export const load: LayoutServerLoad = ({ locals, untrack, url }) => {
	if (!locals.user) {
		const next = untrack(() => `${url.pathname}${url.search}`);
		redirect(303, `/auth/login?next=${encodeURIComponent(next)}`);
	}
	return { user: locals.user };
};
