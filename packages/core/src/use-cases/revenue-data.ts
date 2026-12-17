import type { Uuid } from '../shared/ids';
import type { DocumentLine } from '../documents/document';
import type { Scope, UseCaseContext } from '../ports';
import { revenueEntries } from '../reports/revenue';

/** The ids travel in the URL of a GET, which has a length limit. */
const LINE_LOOKUP_CHUNK = 200;

/** Live Vorgänge (archived ones included), their documents and the revenue they carry. */
export async function loadRevenueData(ctx: UseCaseContext, scope: Scope) {
	const [pipelines, documents, payments] = await Promise.all([
		ctx.repos.pipelines.list(scope, { includeArchived: true }),
		ctx.repos.documents.list(scope),
		ctx.repos.payments.list(scope)
	]);
	const live = new Map(pipelines.map((p) => [p.id as string, p]));
	const documentsOfLivePipelines = documents.filter((d) => live.has(d.pipelineId));
	const grouped = pipelines.map((pipeline) => ({
		pipeline,
		documents: documentsOfLivePipelines.filter((d) => d.pipelineId === pipeline.id)
	}));
	return {
		pipelines: grouped,
		documents: documentsOfLivePipelines,
		payments,
		revenue: revenueEntries(grouped, payments)
	};
}

export async function loadLinesByDocument(
	ctx: UseCaseContext,
	scope: Scope,
	ids: readonly Uuid[]
): Promise<Map<string, DocumentLine[]>> {
	const lines = new Map<string, DocumentLine[]>();
	for (let i = 0; i < ids.length; i += LINE_LOOKUP_CHUNK) {
		const chunk = ids.slice(i, i + LINE_LOOKUP_CHUNK);
		for (const line of await ctx.repos.documentLines.listByDocuments(scope, chunk)) {
			const list = lines.get(line.documentId);
			if (list) list.push(line);
			else lines.set(line.documentId, [line]);
		}
	}
	return lines;
}
