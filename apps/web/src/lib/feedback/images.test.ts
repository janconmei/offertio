import { describe, expect, it } from 'vitest';
import { MAX_EDGE, MAX_IMAGE_BYTES, scaledSize, shouldRetry } from './images';

describe('feedback images', () => {
	it('keeps small images and scales the long edge down, keeping the ratio', () => {
		expect(scaledSize(800, 600)).toEqual({ width: 800, height: 600 });
		expect(scaledSize(MAX_EDGE * 2, MAX_EDGE)).toEqual({ width: MAX_EDGE, height: MAX_EDGE / 2 });
		expect(scaledSize(1000, MAX_EDGE * 2)).toEqual({ width: 500, height: MAX_EDGE });
	});

	it('lowers the quality only while the file is too large and quality remains', () => {
		expect(shouldRetry(MAX_IMAGE_BYTES + 1, 0.8)).toBe(true);
		expect(shouldRetry(MAX_IMAGE_BYTES, 0.8)).toBe(false);
		expect(shouldRetry(MAX_IMAGE_BYTES + 1, 0.4)).toBe(false);
	});
});
