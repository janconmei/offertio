import { safeNext } from '$lib/server/redirect';
import type { PageServerLoad } from './$types';

/** Where finishing or skipping leads. Never the wizard itself, which would loop. */
export const load: PageServerLoad = ({ url }) => {
	const weiter = safeNext(url.searchParams.get('weiter'));
	return { weiter: weiter.startsWith('/einrichten') ? '/' : weiter };
};
