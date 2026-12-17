import { isRedirect, redirect } from '@sveltejs/kit';
import { createApiClient } from '$lib/api/client';
import type {
	Client,
	Member,
	NumberSequence,
	Organisation,
	SetupView,
	SetupWizardData,
	TextTemplate
} from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, data }) => {
	const api = createApiClient(fetch);
	let wizard: SetupWizardData | null = null;
	try {
		const [setup, view, me, templates, clients] = await Promise.all([
			api.get<SetupView>('/organisation/setup'),
			api.get<{ organisation: Organisation; numberSequences: NumberSequence[] }>('/organisation'),
			api.get<Member>('/me'),
			api.get<TextTemplate[]>('/text-templates'),
			api.get<Client[]>('/clients')
		]);
		// Plain members cannot change the organisation; there is nothing for them here.
		if (!setup.progress.canEdit) redirect(303, data.weiter);
		wizard = {
			setup,
			organisation: view.organisation,
			sequences: view.numberSequences,
			me,
			templates,
			clients
		};
	} catch (error) {
		if (isRedirect(error)) throw error;
		// The page explains this and still leads to the app: nothing may trap a new account here.
	}
	return { weiter: data.weiter, wizard };
};
