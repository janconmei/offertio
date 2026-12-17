import type { Scope, UseCaseContext } from '@offertio/core';
import type { Context } from 'hono';

/**
 * What the host must provide. The API knows nothing about Supabase or sessions:
 * the adapter resolves the caller into a Scope, the API maps HTTP to use-cases.
 */
export interface ApiDependencies {
	/** Resolves the acting organisation and member, or null for anonymous requests. */
	authenticate(request: Request): Promise<Scope | null>;
	/** Repositories, clock and ids for this request. */
	context(scope: Scope): UseCaseContext | Promise<UseCaseContext>;
	/** Where feedback goes and who sent it; without this the form reports it is not set up. */
	feedback?: {
		recipient(): string | null;
		senderEmail(request: Request): string | null;
	};
}

export type ApiVariables = {
	scope: Scope;
	ctx: UseCaseContext;
};

export type ApiEnv = { Variables: ApiVariables };

export type ApiContext = Context<ApiEnv>;
