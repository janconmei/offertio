import { seedOrganisation, systemClock, testContext, testScope } from '@offertio/core/testing';
import type { ApiDependencies } from './lib/context';

/**
 * Dependencies backed by in-memory repositories and a demo organisation, for local
 * development and UI work without a Supabase project. One world per process.
 */
export function createInMemoryDependencies(): ApiDependencies {
	const ctx = testContext({ clock: systemClock });
	seedOrganisation(ctx);
	const scope = testScope();
	return {
		authenticate: async () => scope,
		context: () => ctx
	};
}

export const IN_MEMORY_DEMO_USER = {
	id: '00000000-0000-7000-8000-0000000000c1',
	email: 'demo@offertio.local'
};
