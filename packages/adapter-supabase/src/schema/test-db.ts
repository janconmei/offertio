import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';

/**
 * In-process Postgres (PGlite) with the v2 migrations applied, for schema tests
 * without Docker. Supabase's own schemas are shimmed: auth.users holds test users,
 * auth.uid() reads the JWT subject from a session setting like PostgREST does, and
 * storage.objects is the table behind the file store.
 */
const MIGRATIONS_DIR = join(
	dirname(fileURLToPath(import.meta.url)),
	'..',
	'..',
	'..',
	'..',
	'supabase',
	'migrations'
);

function migrationFiles(): string[] {
	return readdirSync(MIGRATIONS_DIR)
		.filter((f) => f.endsWith('.sql'))
		.sort();
}

/** Applies one migration file by name prefix to a database that stopped before it. */
export async function applyMigration(db: PGlite, prefix: string): Promise<void> {
	const file = migrationFiles().find((f) => f.startsWith(prefix));
	if (!file) throw new Error(`no migration starting with ${prefix}`);
	await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
}

/** `before` stops at that file name prefix. */
export async function createTestDb(options: { before?: string } = {}): Promise<PGlite> {
	const db = new PGlite();
	await db.exec(`
		create schema if not exists auth;
		create table if not exists auth.users (
			id uuid primary key,
			email text,
			raw_user_meta_data jsonb not null default '{}'::jsonb,
			created_at timestamptz not null default now()
		);
		create or replace function auth.uid() returns uuid language sql stable as $$
			select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
		$$;
		do $$ begin
			if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
			if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
		end $$;
		grant usage on schema auth to authenticated;
		create schema storage;
		create table storage.buckets (
			id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
		);
		create table storage.objects (
			id uuid primary key default gen_random_uuid(), bucket_id text, name text, unique (bucket_id, name)
		);
		alter table storage.objects enable row level security;
		create function storage.foldername(name text) returns text[] language sql immutable as $$
			select (string_to_array(name, '/'))[1 : cardinality(string_to_array(name, '/')) - 1]
		$$;
		grant usage on schema storage to authenticated;
		grant select, insert, update, delete on storage.objects to authenticated;
	`);
	for (const file of migrationFiles()) {
		if (options.before && file >= options.before) break;
		await db.exec(readFileSync(join(MIGRATIONS_DIR, file), 'utf8'));
	}
	return db;
}

/** Runs `fn` as the authenticated role with the given user, like a PostgREST request. */
export async function asUser<T>(
	db: PGlite,
	userId: string | null,
	fn: () => Promise<T>
): Promise<T> {
	await db.exec(
		`select set_config('request.jwt.claim.sub', '${userId ?? ''}', false); set role authenticated;`
	);
	try {
		return await fn();
	} finally {
		await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
	}
}

export async function signUp(
	db: PGlite,
	id: string,
	email: string,
	meta: Record<string, string> = {}
): Promise<{ organisationId: string; memberId: string }> {
	await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [
		id,
		email,
		JSON.stringify(meta)
	]);
	const row = await db.query<{ organisation_id: string; id: string }>(
		'select organisation_id, id from v2.members where user_id = $1',
		[id]
	);
	const member = row.rows[0];
	if (!member) throw new Error('signup trigger did not create a member');
	return { organisationId: member.organisation_id, memberId: member.id };
}
