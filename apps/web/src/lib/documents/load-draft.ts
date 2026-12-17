import { error, redirect } from '@sveltejs/kit';
import { ApiError, createApiClient } from '$lib/api/client';
import type {
	CatalogItem,
	Client,
	DocumentWithLines,
	Organisation,
	PipelineWithDocuments,
	Project,
	TextTemplate
} from '$lib/api/types';

/** Everything a draft form needs; a document that is no longer a draft goes back to its Vorgang. */
export async function loadDraft(
	fetch: typeof globalThis.fetch,
	params: { id: string; docId: string }
) {
	const api = createApiClient(fetch);
	let loaded: DocumentWithLines;
	let pipeline: PipelineWithDocuments['pipeline'];
	let documents: PipelineWithDocuments['documents'];
	let catalog: CatalogItem[];
	let projects: Project[];
	let organisation: Organisation;
	let client: Client;
	let templates: TextTemplate[];
	try {
		[loaded, { pipeline, documents }, catalog, projects, { organisation }, templates] =
			await Promise.all([
				api.get<DocumentWithLines>(`/documents/${params.docId}`),
				api.get<PipelineWithDocuments>(`/pipelines/${params.id}`),
				api.get<CatalogItem[]>('/catalog-items'),
				api.get<Project[]>('/projects'),
				api.get<{ organisation: Organisation }>('/organisation'),
				api.get<TextTemplate[]>('/text-templates')
			]);
		client = await api.get<Client>(`/clients/${pipeline.clientId}`);
	} catch (e) {
		if (e instanceof ApiError && e.status === 404) error(404, 'Dokument nicht gefunden');
		throw e;
	}
	// Decisions after the fetches: error() and redirect() must not be caught above.
	if (loaded.document.pipelineId !== pipeline.id) error(404, 'Dokument nicht gefunden');
	if (loaded.document.status !== 'draft') redirect(303, `/dokumente/${pipeline.id}`);
	const standard = (kind: 'intro' | 'terms') =>
		templates.find((t) => t.kind === kind && t.language === loaded.document.language)?.body ?? '';
	return {
		document: loaded.document,
		lines: loaded.lines,
		pipeline,
		client,
		catalog,
		projects: projects.filter(
			(p) => p.isActive && (p.clientId === null || p.clientId === client.id)
		),
		organisation,
		standards: { intro: standard('intro'), terms: standard('terms') },
		clientLocked: documents.some((d) => d.finalizedAt !== null)
	};
}
