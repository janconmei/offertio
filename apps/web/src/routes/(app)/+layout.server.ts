import { redirect } from '@sveltejs/kit';
import { createApiClient } from '$lib/api/client';
import type { SetupView } from '$lib/api/types';
import { setupRedirectTarget } from '$lib/server/setup-redirect';
import { SETUP_SEEN_COOKIE } from '$lib/setup/first-run';
import type { LayoutServerLoad } from './$types';

/**
 * Everything under (app) needs a signed-in user. `url` is read untracked: the
 * layout data is then reused across client navigations instead of a server
 * round trip per page; a session that ends mid-way is caught by the API's 401.
 * The same goes for the first-login redirect into the setup wizard: this load is
 * a read, it only runs on full page loads, and hover preloads cannot trigger it.
 */
export const load: LayoutServerLoad = async ({ locals, untrack, url, cookies, fetch }) => {
	if (!locals.user) {
		const next = untrack(() => url.pathname);
		redirect(303, `/auth/login?next=${encodeURIComponent(next)}`);
	}
	const target = await setupRedirectTarget({
		userId: locals.user.id,
		seen: cookies.get(SETUP_SEEN_COOKIE) === locals.user.id,
		path: untrack(() => `${url.pathname}${url.search}`),
		readSetup: () => createApiClient(fetch).get<SetupView>('/organisation/setup')
	});
	if (target) redirect(303, target);
	return { user: locals.user };
};
