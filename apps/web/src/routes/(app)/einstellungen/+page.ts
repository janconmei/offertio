import { createApiClient } from '$lib/api/client';
import type { Member, NumberSequence, Organisation, TextTemplate } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, url, parent }) => {
	const api = createApiClient(fetch);
	const [view, templates, me] = await Promise.all([
		api.get<{ organisation: Organisation; members: Member[]; numberSequences: NumberSequence[] }>(
			'/organisation'
		),
		api.get<TextTemplate[]>('/text-templates'),
		api.get<Member>('/me')
	]);
	return {
		organisation: view.organisation,
		members: view.members,
		me,
		numberSequences: view.numberSequences,
		templates,
		tab: url.searchParams.get('tab') ?? 'organisation',
		email: (await parent()).user.email ?? null
	};
};
