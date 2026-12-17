import { z } from 'zod';
import { toIsoDateTime } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { IsoDateSchema, IsoDateTimeSchema, UuidSchema } from '../shared/schemas';
import { domainError, err, ok, type Result } from '../shared/result';
import { FollowUpStatusSchema, type Activity, type FollowUp } from '../crosscutting/crm';
import type { Scope, UseCaseContext } from '../ports';
import { touch } from './shared';

/**
 * The client timeline: notes, calls and meetings written by people, system events
 * written by use-cases (logSystemActivity). Follow-ups are small reminders per
 * client; overdue is computed from due_on, never stored.
 */
export const AddActivityInputSchema = z.object({
	clientId: UuidSchema,
	type: z.enum(['note', 'call', 'meeting']),
	content: z.string().trim().min(1).max(10_000),
	/** Defaults to now. */
	occurredAt: IsoDateTimeSchema.optional(),
	documentId: UuidSchema.nullish()
});
export type AddActivityInput = z.infer<typeof AddActivityInputSchema>;

export const CreateFollowUpInputSchema = z.object({
	clientId: UuidSchema,
	dueOn: IsoDateSchema,
	description: z.string().trim().min(1).max(2000),
	documentId: UuidSchema.nullish()
});
export type CreateFollowUpInput = z.infer<typeof CreateFollowUpInputSchema>;

export const UpdateFollowUpInputSchema = z.object({
	followUpId: UuidSchema,
	dueOn: IsoDateSchema.optional(),
	description: z.string().trim().min(1).max(2000).optional(),
	status: FollowUpStatusSchema.optional()
});
export type UpdateFollowUpInput = z.infer<typeof UpdateFollowUpInputSchema>;

async function requireLiveClient(ctx: UseCaseContext, scope: Scope, clientId: Uuid) {
	const client = await ctx.repos.clients.findById(scope, clientId);
	if (!client || client.deletedAt !== null)
		return err(domainError('not_found', 'Client not found', { clientId }));
	return ok(client);
}

async function checkDocument(
	ctx: UseCaseContext,
	scope: Scope,
	documentId: Uuid | null | undefined
): Promise<Result<Uuid | null>> {
	if (!documentId) return ok(null);
	const document = await ctx.repos.documents.findById(scope, documentId);
	if (!document) return err(domainError('not_found', 'Document not found', { documentId }));
	return ok(document.id);
}

export async function addActivity(
	ctx: UseCaseContext,
	scope: Scope,
	input: AddActivityInput
): Promise<Result<Activity>> {
	const client = await requireLiveClient(ctx, scope, input.clientId);
	if (!client.ok) return client;
	const documentId = await checkDocument(ctx, scope, input.documentId);
	if (!documentId.ok) return documentId;
	const now = toIsoDateTime(ctx.clock.now());
	const activity: Activity = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		clientId: client.value.id,
		type: input.type,
		content: input.content,
		occurredAt: input.occurredAt ?? now,
		documentId: documentId.value,
		createdBy: scope.memberId
	};
	await ctx.repos.activities.insert(scope, activity);
	return ok(activity);
}

export async function createFollowUp(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateFollowUpInput
): Promise<Result<FollowUp>> {
	const client = await requireLiveClient(ctx, scope, input.clientId);
	if (!client.ok) return client;
	const documentId = await checkDocument(ctx, scope, input.documentId);
	if (!documentId.ok) return documentId;
	const now = toIsoDateTime(ctx.clock.now());
	const followUp: FollowUp = {
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		clientId: client.value.id,
		dueOn: input.dueOn,
		description: input.description,
		status: 'pending',
		documentId: documentId.value
	};
	await ctx.repos.followUps.insert(scope, followUp);
	return ok(followUp);
}

export async function updateFollowUp(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateFollowUpInput
): Promise<Result<FollowUp>> {
	const current = await ctx.repos.followUps.findById(scope, input.followUpId);
	if (!current) return err(domainError('not_found', 'Follow-up not found'));
	const next = touch(ctx, {
		...current,
		dueOn: input.dueOn ?? current.dueOn,
		description: input.description ?? current.description,
		status: input.status ?? current.status
	});
	await ctx.repos.followUps.update(scope, next);
	return ok(next);
}
