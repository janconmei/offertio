import { describe, expect, it } from 'vitest';
import { ApiError } from '$lib/api/client';
import { errorMessage } from './error-message';

describe('errorMessage', () => {
	it('uses the German message of an API error', () => {
		const error = new ApiError(403, { code: 'forbidden', message: 'Nope' });
		expect(errorMessage(error, 403)).toBe(error.userMessage);
	});

	it('asks to sign in again on 401', () => {
		const error = new ApiError(401, { code: 'unauthorized', message: 'x' });
		expect(errorMessage(error, 401)).toBe('Bitte melde dich erneut an.');
	});

	it('never leaks technical messages', () => {
		expect(errorMessage(new Error('secret stack detail'), 500)).toBe(
			'Da ist etwas schiefgelaufen.'
		);
		expect(errorMessage(new Error('x'), 404)).toBe('Diese Seite gibt es nicht.');
	});
});
