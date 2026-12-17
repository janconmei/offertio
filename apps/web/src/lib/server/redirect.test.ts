import { describe, expect, it } from 'vitest';
import { safeNext } from './redirect';

describe('safeNext', () => {
	it('keeps same-origin paths', () => {
		expect(safeNext('/kunden/1')).toBe('/kunden/1');
		expect(safeNext('/dokumente?archiv=1')).toBe('/dokumente?archiv=1');
		expect(safeNext('/')).toBe('/');
		expect(safeNext(null)).toBe('/');
	});
	it('rejects every way of leaving the origin', () => {
		for (const bad of [
			'https://evil.example',
			'//evil.example',
			'/\\evil.example',
			'/\t//evil.example',
			'/%09//evil.example'.replace('%09', '\t'),
			'/\n//evil.example',
			'/..//evil.example',
			'javascript:alert(1)',
			'\\evil.example'
		]) {
			expect(safeNext(bad), bad).toBe('/');
		}
	});
});
