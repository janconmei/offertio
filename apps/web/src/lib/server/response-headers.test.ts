import { describe, expect, it } from 'vitest';
import { protectResponse } from './response-headers';

const of = (type: string) =>
	protectResponse(new Response('x', { headers: { 'content-type': type } })).headers;

describe('protectResponse()', () => {
	it.each(['text/html; charset=utf-8', 'application/json', 'application/pdf'])(
		'keeps %s out of search engines',
		(type) => {
			expect(of(type).get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
		}
	);

	it('never lets a page be framed or its type be guessed', () => {
		const headers = of('text/html; charset=utf-8');
		expect(headers.get('x-frame-options')).toBe('DENY');
		expect(headers.get('x-content-type-options')).toBe('nosniff');
	});

	it('tells other sites nothing about this address', () => {
		expect(of('text/html').get('referrer-policy')).toBe('same-origin');
	});

	it('copes with responses whose headers cannot be changed', () => {
		const response = protectResponse(Response.redirect('https://example.ch/', 303));
		expect(response.status).toBe(303);
		expect(response.headers.get('x-robots-tag')).toContain('noindex');
	});
});
