import { loadDraft } from '$lib/documents/load-draft';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch, params }) => loadDraft(fetch, params);
