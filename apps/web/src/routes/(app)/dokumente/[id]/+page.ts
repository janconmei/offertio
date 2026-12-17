import { error } from '@sveltejs/kit';
import { ApiError, createApiClient } from '$lib/api/client';
import type { Client, PipelineDetail } from '$lib/api/types';
import type { PageLoad } from './$types';

export const load: PageLoad = async ({ fetch, params }) => {
	const api = createApiClient(fetch);
	try {
		const detail = await api.get<PipelineDetail>(`/pipelines/${params.id}`);
		const client = await api.get<Client>(`/clients/${detail.pipeline.clientId}`);
		const extras: Record<
			string,
			{
				lines: PipelineDetail['lines'];
				payments: PipelineDetail['payments'];
				reminders: PipelineDetail['reminders'];
			}
		> = {};
		for (const document of detail.documents) {
			extras[document.id] = {
				lines: detail.lines.filter((l) => l.documentId === document.id),
				payments: detail.payments.filter((p) => p.documentId === document.id),
				reminders: detail.reminders.filter((r) => r.documentId === document.id)
			};
		}
		return { pipeline: detail.pipeline, documents: detail.documents, client, extras };
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) error(404, 'Vorgang nicht gefunden');
		throw e;
	}
};
