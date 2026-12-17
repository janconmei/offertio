import type { HandleClientError } from '@sveltejs/kit';
import { errorMessage } from '$lib/error-message';

/** Errors thrown in browser loads reach the error page with a German message. */
export const handleError: HandleClientError = ({ error, status }) => ({
	message: errorMessage(error, status)
});
