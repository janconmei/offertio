import { describe, expect, it } from 'vitest';
import { allow, clearRateLimits } from './rate-limit';
import { rateLimitKind } from './api';

describe('rate limit', () => {
	it('allows up to the capacity, then refills over time', () => {
		clearRateLimits();
		const limit = { capacity: 3, refillPerSecond: 1 };
		const t0 = 1_000_000;
		expect(allow('u1', limit, t0)).toBe(true);
		expect(allow('u1', limit, t0)).toBe(true);
		expect(allow('u1', limit, t0)).toBe(true);
		expect(allow('u1', limit, t0)).toBe(false);
		expect(allow('u2', limit, t0)).toBe(true);
		expect(allow('u1', limit, t0 + 1_000)).toBe(true);
		expect(allow('u1', limit, t0 + 1_000)).toBe(false);
	});
});

describe('rateLimitKind', () => {
	const kind = (method: string, path: string) => rateLimitKind(method, `/api/v1${path}`);

	it('counts PDF rendering, including the wizard sample, against the pdf bucket', () => {
		expect(kind('GET', '/documents/abc/pdf')).toBe('pdf');
		expect(kind('GET', '/organisation/sample-pdf')).toBe('pdf');
	});

	it('leaves ordinary reads alone', () => {
		expect(kind('GET', '/organisation/setup')).toBeNull();
		expect(kind('GET', '/clients')).toBeNull();
	});

	it('classifies writes, uploads and feedback', () => {
		expect(kind('POST', '/organisation/setup/complete')).toBe('mutation');
		expect(kind('PUT', '/organisation/logo')).toBe('upload');
		expect(kind('POST', '/feedback')).toBe('feedback');
		expect(kind('POST', '/documents/abc/send')).toBe('mail');
		expect(kind('POST', '/documents/abc/reminders/def/send')).toBe('mail');
	});
});
