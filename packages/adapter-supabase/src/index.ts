/**
 * @offertio/adapter-supabase: implements the core ports on Supabase (Postgres schema
 * `v2` with RLS, Storage, Auth). supabase/migrations holds the schema; src/schema
 * tests it on an in-process Postgres.
 */
export { createV2Client, type Db, type V2ClientOptions } from './client';
export { createRepositories, SupabaseError } from './repositories';
export { createFileStorage, FILES_BUCKET } from './files';
export { createSupabaseContext, resolveScope, type SupabaseContext } from './context';
export { fromRow, fromRows, toRow } from './mappers';

/** Types the host needs without depending on the core directly. */
export type { Scope, Uuid } from '@offertio/core';
