import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '$lib/api/client';
import {
	createTimerBillable,
	elapsedSeconds,
	formatElapsed,
	liveValue,
	pageShowsTimer,
	readRunningTimer
} from './timer';

function memoryStorage() {
	const values = new Map<string, string>();
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
		removeItem: (key: string) => void values.delete(key)
	};
}

describe('formatElapsed', () => {
	it('shows hours, minutes and seconds', () => {
		expect(formatElapsed(0)).toBe('0:00:00');
		expect(formatElapsed(3725)).toBe('1:02:05');
		expect(formatElapsed(36_000)).toBe('10:00:00');
	});
});

describe('elapsedSeconds', () => {
	it('counts whole seconds and never goes below zero', () => {
		const start = '2026-03-01T10:00:00.000Z';
		expect(elapsedSeconds(start, Date.parse('2026-03-01T10:00:09.900Z'))).toBe(9);
		expect(elapsedSeconds(start, Date.parse('2026-03-01T09:59:00.000Z'))).toBe(0);
	});
});

describe('liveValue', () => {
	it('is an integer amount of Rappen', () => {
		expect(liveValue(15000, 3600)).toBe(15000);
		expect(liveValue(15000, 1800)).toBe(7500);
		expect(Number.isInteger(liveValue(12345, 77))).toBe(true);
	});
});

describe('pageShowsTimer', () => {
	it('is true only where the page has the timer itself', () => {
		expect(pageShowsTimer('/zeit')).toBe(true);
		expect(pageShowsTimer('/zeit/projekte/abc')).toBe(true);
		expect(pageShowsTimer('/zeit/projekte/abc/aufgaben/def')).toBe(true);
		expect(pageShowsTimer('/zeit/projekte')).toBe(false);
		expect(pageShowsTimer('/')).toBe(false);
		expect(pageShowsTimer('/dokumente')).toBe(false);
	});
});

describe('createTimerBillable', () => {
	it('defaults to billable and remembers the choice per timer', () => {
		const storage = memoryStorage();
		const flag = createTimerBillable(() => storage);
		expect(flag.isBillable('t1')).toBe(true);
		flag.set('t1', false);
		expect(flag.isBillable('t1')).toBe(false);
		expect(flag.isBillable('t2')).toBe(true);
		flag.set('t1', true);
		expect(flag.isBillable('t1')).toBe(true);
	});

	it('falls back to billable when storage is unavailable', () => {
		const flag = createTimerBillable(() => {
			throw new Error('no storage');
		});
		expect(flag.isBillable('t1')).toBe(true);
		expect(() => flag.set('t1', false)).not.toThrow();
	});
});

describe('readRunningTimer', () => {
	const nothing = { timer: null, project: null, task: null };

	it('reads the view once', async () => {
		const view = { timer: { id: 't1' }, project: null, task: null };
		const get = vi.fn().mockResolvedValue(view);
		expect(await readRunningTimer({ get } as unknown as ApiClient)).toBe(view);
		expect(get).toHaveBeenCalledExactlyOnceWith('/timer');
	});

	it('does not take the page down when the read fails', async () => {
		const get = vi.fn().mockRejectedValue(new Error('offline'));
		expect(await readRunningTimer({ get } as unknown as ApiClient)).toEqual(nothing);
	});
});
