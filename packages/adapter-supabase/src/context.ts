import {
	MemberSchema,
	systemClock,
	uuidV7Generator,
	type Clock,
	type FileStorage,
	type IdGenerator,
	type Mailer,
	type Repositories,
	type Scope,
	type UseCaseContext,
	type Uuid
} from '@offertio/core';
import type { Db } from './client';
import { createFileStorage } from './files';
import { fromRows } from './mappers';
import { createRepositories } from './repositories';

export interface SupabaseContext extends UseCaseContext {
	files: FileStorage;
	repos: Repositories;
}

/** Everything the use-cases need, bound to one supabase-js client (one request). */
export function createSupabaseContext(
	db: Db,
	options: { clock?: Clock; ids?: IdGenerator; mail?: Mailer | null } = {}
): SupabaseContext {
	return {
		clock: options.clock ?? systemClock,
		ids: options.ids ?? uuidV7Generator,
		repos: createRepositories(db),
		files: createFileStorage(db),
		mail: options.mail ?? null
	};
}

/**
 * The organisation a signed-in user acts for. v1 has one organisation per user
 * (the signup trigger creates it); the first membership wins until a switcher exists.
 */
export async function resolveScope(db: Db, userId: Uuid): Promise<Scope | null> {
	const found = await firstMembership(db, userId);
	if (found) return found;
	// Users from before v2 never passed the signup trigger: create their organisation now.
	const { error } = await db.rpc('ensure_own_organisation');
	if (error) throw new Error(`organisation bootstrap failed: ${error.message}`);
	return firstMembership(db, userId);
}

async function firstMembership(db: Db, userId: Uuid): Promise<Scope | null> {
	// Own (accepted) memberships win over rows another owner inserted as an invitation.
	const { data, error } = await db
		.from('members')
		.select('*')
		.eq('user_id', userId)
		.order('accepted_at', { ascending: true, nullsFirst: false })
		.order('created_at')
		.limit(1);
	if (error) throw new Error(`members lookup failed: ${error.message}`);
	const member = fromRows(MemberSchema, (data ?? []) as Record<string, unknown>[])[0];
	if (!member || member.acceptedAt === null) return null;
	return { organisationId: member.organisationId, memberId: member.id };
}
