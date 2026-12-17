import { describe, expect, it } from 'vitest';
import { setupEntryPath } from './first-run';

describe('setupEntryPath', () => {
	it('sends the plain home page straight in', () => {
		expect(setupEntryPath('/')).toBe('/einrichten');
	});

	it('keeps a deep link as the way back', () => {
		expect(setupEntryPath('/kunden/abc?tab=x')).toBe(
			`/einrichten?weiter=${encodeURIComponent('/kunden/abc?tab=x')}`
		);
	});
});
