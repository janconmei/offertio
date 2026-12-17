import { describe, expect, it } from 'vitest';
import { addTags, TAG_VARIANTS, tagVariant } from './tags';

describe('tagVariant()', () => {
	it('gives a tag the same colour every time, ignoring case', () => {
		expect(tagVariant('Stammkunde')).toBe(tagVariant('Stammkunde'));
		expect(tagVariant('STAMMKUNDE')).toBe(tagVariant('stammkunde'));
	});

	it('only uses the palette and spreads across it', () => {
		const seen = new Set(
			['vip', 'neu', 'bern', 'zürich', 'agentur', 'web', 'print', 'alt', 'x', 'yz'].map(tagVariant)
		);
		for (const variant of seen) expect(TAG_VARIANTS).toContain(variant);
		expect(seen.size).toBeGreaterThan(1);
	});
});

describe('addTags()', () => {
	it('splits on commas, trims and keeps the order', () => {
		expect(addTags(['a'], ' b, c ,')).toEqual(['a', 'b', 'c']);
	});

	it('does not add a tag twice', () => {
		expect(addTags(['a'], 'a, b, b')).toEqual(['a', 'b']);
	});

	it('leaves the list alone for empty input', () => {
		expect(addTags(['a'], ' , ')).toEqual(['a']);
	});
});
