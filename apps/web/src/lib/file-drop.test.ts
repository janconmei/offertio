import { describe, expect, it } from 'vitest';
import { matchesAccept } from './file-drop';

describe('matchesAccept', () => {
	it('checks the mime type against the list', () => {
		expect(matchesAccept({ type: 'image/png' }, 'image/png,image/jpeg')).toBe(true);
		expect(matchesAccept({ type: 'image/jpeg' }, 'image/png, image/jpeg')).toBe(true);
		expect(matchesAccept({ type: 'image/svg+xml' }, 'image/png,image/jpeg')).toBe(false);
		expect(matchesAccept({ type: '' }, 'image/png')).toBe(false);
	});
});
