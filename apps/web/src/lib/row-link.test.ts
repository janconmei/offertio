import { describe, expect, it } from 'vitest';
import { shouldFollowRow } from './row-link';

const click = (overrides: Partial<Parameters<typeof shouldFollowRow>[0]> = {}) => ({
	button: 0,
	metaKey: false,
	ctrlKey: false,
	shiftKey: false,
	altKey: false,
	target: null,
	...overrides
});

describe('shouldFollowRow', () => {
	it('follows a plain left click on the row', () => {
		expect(shouldFollowRow(click())).toBe(true);
	});

	it('leaves modifier clicks and other buttons to the browser', () => {
		expect(shouldFollowRow(click({ metaKey: true }))).toBe(false);
		expect(shouldFollowRow(click({ ctrlKey: true }))).toBe(false);
		expect(shouldFollowRow(click({ button: 1 }))).toBe(false);
	});

	it('does not navigate while text is selected', () => {
		expect(shouldFollowRow(click(), 'INV-2026')).toBe(false);
	});

	it('ignores clicks on nested links and buttons', () => {
		const insideLink = { closest: (selector: string) => (selector.includes('a') ? {} : null) };
		const plainCell = { closest: () => null };
		expect(shouldFollowRow(click({ target: insideLink as unknown as EventTarget }))).toBe(false);
		expect(shouldFollowRow(click({ target: plainCell as unknown as EventTarget }))).toBe(true);
	});
});
