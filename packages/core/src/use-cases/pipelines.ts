import { z } from 'zod';
import { toIsoDateTime } from '../shared/dates';
import { domainError, err, ok, type Result } from '../shared/result';
import { NameSchema, UuidSchema } from '../shared/schemas';
import type { Document, Pipeline } from '../documents/document';
import { resolveDocumentLanguage } from '../documents/defaults';
import type { Scope, UseCaseContext } from '../ports';
import { trashDrafts } from './documents/bill-time';
import { loadPipeline, touch } from './shared';

export const CreatePipelineInputSchema = z.object({
	clientId: UuidSchema,
	title: NameSchema,
	projectId: UuidSchema.optional()
});
export type CreatePipelineInput = z.infer<typeof CreatePipelineInputSchema>;

/** A Vorgang groups the documents of one job for one client. */
export async function createPipeline(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreatePipelineInput
): Promise<Result<Pipeline>> {
	const client = await ctx.repos.clients.findById(scope, input.clientId);
	if (!client || client.deletedAt !== null) {
		return err(domainError('not_found', 'Client not found', { clientId: input.clientId }));
	}
	if (input.projectId && !(await ctx.repos.projects.findById(scope, input.projectId))) {
		return err(domainError('not_found', 'Project not found', { projectId: input.projectId }));
	}
	const now = toIsoDateTime(ctx.clock.now());
	const pipeline: Pipeline = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		clientId: client.id,
		title: input.title,
		projectId: input.projectId ?? null,
		status: 'draft',
		archivedAt: null
	};
	await ctx.repos.pipelines.insert(scope, pipeline);
	return ok(pipeline);
}

export const UpdatePipelineInputSchema = z.object({
	pipelineId: UuidSchema,
	title: NameSchema.optional(),
	clientId: UuidSchema.optional()
});
export type UpdatePipelineInput = z.infer<typeof UpdatePipelineInputSchema>;

const live = (documents: readonly Document[]) => documents.filter((d) => d.deletedAt === null);

/** Lines bill someone else's work when their project belongs to another client. */
async function billsForeignProject(
	ctx: UseCaseContext,
	scope: Scope,
	pipeline: Pipeline,
	documents: readonly Document[],
	clientId: Pipeline['clientId']
): Promise<boolean> {
	const lines = await ctx.repos.documentLines.listByDocuments(
		scope,
		documents.map((d) => d.id)
	);
	const used = new Set(
		[pipeline.projectId, ...lines.map((l) => l.projectId)].filter((id) => id !== null)
	);
	if (used.size === 0) return false;
	const projects = await ctx.repos.projects.list(scope);
	return projects.some((p) => used.has(p.id) && p.clientId !== null && p.clientId !== clientId);
}

/**
 * Title and client of a Vorgang. The title is free: a finalized PDF keeps the one it
 * was frozen with (Entscheidung 11). The client is fixed once a document is finalized,
 * because its snapshot names the old client (Invariante 11).
 */
export async function updatePipeline(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdatePipelineInput
): Promise<Result<Pipeline>> {
	const parsed = UpdatePipelineInputSchema.safeParse(input);
	if (!parsed.success)
		return err(domainError('validation', 'Invalid Vorgang', { issues: parsed.error.issues }));
	const { pipelineId, title, clientId } = parsed.data;
	const loaded = await loadPipeline(ctx, scope, pipelineId);
	if (!loaded.ok) return loaded;
	const pipeline = loaded.value;

	if (clientId !== undefined && clientId !== pipeline.clientId) {
		const client = await ctx.repos.clients.findById(scope, clientId);
		if (!client || client.deletedAt !== null) {
			return err(domainError('not_found', 'Client not found', { clientId }));
		}
		const documents = live(await ctx.repos.documents.listByPipeline(scope, pipeline.id));
		if (documents.some((d) => d.finalizedAt !== null)) {
			return err(
				domainError('precondition_failed', 'The client is fixed once a document is finalized', {
					hint: 'Der Kunde lässt sich nicht mehr ändern, sobald ein Dokument finalisiert ist.'
				})
			);
		}
		if (await billsForeignProject(ctx, scope, pipeline, documents, clientId)) {
			return err(
				domainError('precondition_failed', 'Lines bill a project of another client', {
					hint: 'Die Positionen enthalten Zeit aus einem Projekt des bisherigen Kunden. Entferne sie zuerst.'
				})
			);
		}
		const organisation = await ctx.repos.organisations.findById(scope.organisationId);
		if (!organisation) return err(domainError('not_found', 'Organisation not found'));
		const language = resolveDocumentLanguage(organisation, client);
		for (const document of documents) {
			if (document.language !== language) {
				await ctx.repos.documents.update(scope, touch(ctx, { ...document, language }));
			}
		}
	}

	const updated = touch(ctx, {
		...pipeline,
		title: title ?? pipeline.title,
		clientId: clientId ?? pipeline.clientId
	});
	await ctx.repos.pipelines.update(scope, updated);
	return ok(updated);
}

/**
 * Moves a Vorgang and its drafts to the trash under one timestamp, so they come back
 * together. A Vorgang with a finalized document stays (datenmodell, Papierkorb).
 */
export async function deletePipeline(
	ctx: UseCaseContext,
	scope: Scope,
	input: { pipelineId: z.infer<typeof UuidSchema> }
): Promise<Result<void>> {
	const loaded = await loadPipeline(ctx, scope, input.pipelineId);
	if (!loaded.ok) return loaded;
	const documents = live(await ctx.repos.documents.listByPipeline(scope, loaded.value.id));
	if (documents.some((d) => d.finalizedAt !== null)) {
		return err(
			domainError('precondition_failed', 'A Vorgang with finalized documents cannot be deleted', {
				hint: 'Ein Vorgang mit finalisierten Dokumenten lässt sich nicht löschen.'
			})
		);
	}
	const deletedAt = toIsoDateTime(ctx.clock.now());
	const trashed = await trashDrafts(ctx, scope, documents, deletedAt);
	if (!trashed.ok) return trashed;
	await ctx.repos.pipelines.update(scope, touch(ctx, { ...loaded.value, deletedAt }));
	return ok(undefined);
}
