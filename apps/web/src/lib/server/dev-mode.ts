import { env } from '$env/dynamic/private';
import type { ApiDependencies } from '@offertio/api';

/**
 * Local development without a Supabase project: OFFERTIO_DEV_INMEMORY=1 signs in a
 * demo user and keeps all data in memory for the lifetime of the dev server.
 * Refused in production builds.
 */
export function devInMemoryEnabled(): boolean {
	// Allow-list: only a development process honours the flag, never a build that merely
	// forgot to set NODE_ENV.
	return env.OFFERTIO_DEV_INMEMORY === '1' && process.env['NODE_ENV'] === 'development';
}

let dependencies: Promise<ApiDependencies> | null = null;

/** One shared in-memory world per dev server process. */
export function devDependencies(): Promise<ApiDependencies> {
	dependencies ??= import('@offertio/api/dev').then((m) => ({
		...m.createInMemoryDependencies(),
		feedback: { recipient: () => 'team@offertio.local', senderEmail: () => DEV_USER.email }
	}));
	return dependencies;
}

export const DEV_USER = {
	id: '00000000-0000-7000-8000-0000000000c1',
	email: 'demo@offertio.local'
};
