import { describe, expect, it } from 'vitest';
import { isUuid, uuidV7, uuidV7Timestamp } from './ids';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('uuidV7()', () => {
	it('produces RFC 9562 version 7 identifiers', () => {
		for (let i = 0; i < 50; i++) {
			expect(uuidV7()).toMatch(UUID_V7);
		}
	});

	it('embeds the millisecond timestamp', () => {
		const now = 1_730_000_000_000;
		const id = uuidV7(now);
		expect(uuidV7Timestamp(id)).toBe(now);
	});

	it('sorts lexicographically by creation time', () => {
		const earlier = uuidV7(1_000);
		const later = uuidV7(2_000);
		expect(earlier < later).toBe(true);
	});

	it('does not repeat', () => {
		const ids = new Set(Array.from({ length: 1000 }, () => uuidV7()));
		expect(ids.size).toBe(1000);
	});
});

describe('isUuid()', () => {
	it('accepts any RFC 4122/9562 uuid and rejects the rest', () => {
		expect(isUuid('018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f')).toBe(true);
		expect(isUuid('123e4567-e89b-12d3-a456-426614174000')).toBe(true);
		expect(isUuid('not-a-uuid')).toBe(false);
		expect(isUuid('')).toBe(false);
	});
});
