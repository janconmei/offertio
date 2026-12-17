import { loadDraft } from '$lib/documents/load-draft';
import type { PageLoad } from './$types';

// Does not read the URL: a step change keeps the data and the open form.
export const load: PageLoad = ({ fetch, params }) => loadDraft(fetch, params);
