import { error } from '@sveltejs/kit';
import { ApiError, createApiClient } from '$lib/api/client';
import type {
	Activity,
	Client,
	ContactPerson,
	FollowUp,
	Payment,
	PipelineWithDocuments,
	Project,
	TimeEntry
} from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const api = createApiClient(fetch);
	try {
		const [client, contacts, activities, pipelines, followUps, payments, projects, timeEntries] =
			await Promise.all([
				api.get<Client>(`/clients/${params.id}`),
				api.get<ContactPerson[]>(`/clients/${params.id}/contacts`),
				api.get<Activity[]>(`/clients/${params.id}/activities`),
				api.get<PipelineWithDocuments[]>(`/pipelines?clientId=${params.id}&includeArchived=true`),
				api.get<FollowUp[]>(`/clients/${params.id}/follow-ups`),
				api.get<Payment[]>('/payments'),
				api.get<Project[]>('/projects'),
				api.get<TimeEntry[]>(`/time-entries?clientId=${params.id}`)
			]);
		return {
			client,
			contacts,
			activities,
			followUps,
			pipelines,
			payments,
			projects: projects.filter((p) => p.clientId === params.id),
			timeEntries
		};
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) error(404, 'Kunde nicht gefunden');
		throw e;
	}
};
