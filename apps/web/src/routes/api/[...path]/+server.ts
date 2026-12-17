import { handleApiRequest } from '$lib/server/api';
import type { RequestHandler } from './$types';

// Every HTTP method under /api/* is forwarded to the Hono app. The user verified in
// hooks.server.ts scopes the data access; the web app never talks to core or
// Supabase data directly.
export const fallback: RequestHandler = (event) => handleApiRequest(event);
