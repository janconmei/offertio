import { describe, expect, it } from 'vitest';
import type { ApiClient } from '$lib/api/client';
import { readTrashCount, trashBadge } from './trash';

describe('trashBadge', () => {
	it('caps the number at what fits', () => {
		expect(trashBadge(3, 99)).toBe('3');
		expect(trashBadge(120, 99)).toBe('99+');
		expect(trashBadge(12, 9)).toBe('9+');
	});
});

describe('readTrashCount', () => {
	it('reads the count and treats a failure as an empty trash', async () => {
		const good = { get: async () => ({ count: 4 }) } as unknown as ApiClient;
		const bad = {
			get: async () => {
				throw new Error('down');
			}
		} as unknown as ApiClient;
		expect(await readTrashCount(good)).toBe(4);
		expect(await readTrashCount(bad)).toBe(0);
	});
});
