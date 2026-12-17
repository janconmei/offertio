import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * supabase-js bound to schema `v2`. Row types are validated by the core's Zod
 * schemas in the mappers, so the client itself stays untyped here.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = SupabaseClient<any, 'v2', any>;

export interface V2ClientOptions {
	url: string;
	/** anon key for user requests, service role key for jobs and the migration. */
	key: string;
	/** The caller's access token; with it RLS evaluates as that user. */
	accessToken?: string | undefined;
}

export function createV2Client(options: V2ClientOptions): Db {
	return createClient(options.url, options.key, {
		db: { schema: 'v2' },
		auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
		global: options.accessToken
			? { headers: { Authorization: `Bearer ${options.accessToken}` } }
			: {}
	}) as Db;
}
