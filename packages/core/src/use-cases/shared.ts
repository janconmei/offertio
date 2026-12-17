import { toIsoDateTime } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import type { Document, Pipeline } from '../documents/document';
import { derivePipelineStatus } from '../documents/status';
import type { Activity } from '../crosscutting/crm';
import type { Scope, UseCaseContext } from '../ports';

export async function loadDocument(
	ctx: UseCaseContext,
	scope: Scope,
	documentId: Uuid
): Promise<Result<Document>> {
	const document = await ctx.repos.documents.findById(scope, documentId);
	if (!document || document.deletedAt !== null) {
		return err(domainError('not_found', 'Document not found', { documentId }));
	}
	return ok(document);
}

export async function loadPipeline(
	ctx: UseCaseContext,
	scope: Scope,
	pipelineId: Uuid
): Promise<Result<Pipeline>> {
	const pipeline = await ctx.repos.pipelines.findById(scope, pipelineId);
	if (!pipeline || pipeline.deletedAt !== null) {
		return err(domainError('not_found', 'Pipeline not found', { pipelineId }));
	}
	return ok(pipeline);
}

/** Stamps updatedAt; adapters use it for optimistic locking. */
export function touch<T extends { updatedAt: string }>(ctx: UseCaseContext, entity: T): T {
	return { ...entity, updatedAt: toIsoDateTime(ctx.clock.now()) };
}

/** Invariante 1: anything frozen is rejected before it reaches the adapter. */
export function requireDraft(document: Document): Result<Document> {
	if (document.finalizedAt !== null) {
		return err(
			domainError('immutable', 'Finalized documents cannot be changed', {
				documentId: document.id,
				number: document.number
			})
		);
	}
	return ok(document);
}

/** Pipeline status is derived from its live documents after every change. */
export async function refreshPipelineStatus(
	ctx: UseCaseContext,
	scope: Scope,
	pipelineId: Uuid
): Promise<void> {
	const pipeline = await ctx.repos.pipelines.findById(scope, pipelineId);
	if (!pipeline) return;
	const documents = await ctx.repos.documents.listByPipeline(scope, pipelineId);
	const status = derivePipelineStatus(documents, ctx.clock.today());
	if (status !== pipeline.status) {
		await ctx.repos.pipelines.update(scope, touch(ctx, { ...pipeline, status }));
	}
}

/** System events on the client timeline are written here, never by the UI. */
export async function logSystemActivity(
	ctx: UseCaseContext,
	scope: Scope,
	input: { clientId: Uuid; content: string; documentId?: Uuid }
): Promise<void> {
	const now = toIsoDateTime(ctx.clock.now());
	const activity: Activity = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		clientId: input.clientId,
		type: 'system',
		content: input.content,
		occurredAt: now,
		documentId: input.documentId ?? null,
		createdBy: scope.memberId
	};
	await ctx.repos.activities.insert(scope, activity);
}

/**
 * Ids named in client input must exist in the caller's organisation. Foreign-key
 * checks in the database ignore RLS, so a cross-organisation id would otherwise be
 * accepted silently.
 */
export async function verifyLineReferences(
	ctx: UseCaseContext,
	scope: Scope,
	lines: readonly {
		catalogItemId?: string | null | undefined;
		projectId?: string | null | undefined;
	}[]
): Promise<Result<void>> {
	const catalogItemIds = new Set(lines.map((l) => l.catalogItemId).filter(Boolean) as Uuid[]);
	const projectIds = new Set(lines.map((l) => l.projectId).filter(Boolean) as Uuid[]);
	for (const catalogItemId of catalogItemIds) {
		if (!(await ctx.repos.catalogItems.findById(scope, catalogItemId)))
			return err(domainError('not_found', 'Catalog item not found', { catalogItemId }));
	}
	for (const projectId of projectIds) {
		if (!(await ctx.repos.projects.findById(scope, projectId)))
			return err(domainError('not_found', 'Project not found', { projectId }));
	}
	return ok(undefined);
}

/** German labels for activity texts (de-CH). */
export const DOCUMENT_TYPE_LABELS_DE = {
	offer: 'Offerte',
	invoice: 'Rechnung',
	delivery_note: 'Lieferschein',
	credit_note: 'Gutschrift'
} as const;
