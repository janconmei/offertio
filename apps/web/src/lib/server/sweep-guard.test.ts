import { describe, expect, it } from 'vitest';
import { isSweepRequest, routedPath } from './sweep-guard';

describe('sweep guard', () => {
	it('sees through percent-encoding like the router', () => {
		expect(routedPath('https://x.ch/api/v1/maintenance/swee%70?a=1')).toBe(
			'/api/v1/maintenance/sweep'
		);
		expect(routedPath('https://x.ch/api/%E0%A4%A')).toBe('/api/%E0%A4%A');
	});

	it('recognises only the sweep call', () => {
		expect(isSweepRequest('POST', '/api/v1/maintenance/sweep')).toBe(true);
		expect(isSweepRequest('GET', '/api/v1/maintenance/sweep')).toBe(false);
		expect(isSweepRequest('POST', '/api/v1/expenses')).toBe(false);
	});
});
