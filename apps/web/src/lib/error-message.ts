import { ApiError } from '$lib/api/client';

/** The German text the error page shows; technical details stay in the log. */
export function errorMessage(error: unknown, status: number): string {
	if (error instanceof ApiError) {
		return error.status === 401 ? 'Bitte melde dich erneut an.' : error.userMessage;
	}
	return status === 404 ? 'Diese Seite gibt es nicht.' : 'Da ist etwas schiefgelaufen.';
}
