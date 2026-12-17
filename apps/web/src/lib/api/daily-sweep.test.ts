import { describe, expect, it, vi } from 'vitest';
import { createDailySweep } from './daily-sweep';

function storage(): Pick<Storage, 'getItem' | 'setItem'> {
	const values = new Map<string, string>();
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => void values.set(key, value)
	};
}

function setup(result: { expensesCreated: number; offersExpired: number } = none) {
	const run = vi.fn(async () => result);
	const refresh = vi.fn(async () => undefined);
	const sweep = createDailySweep({ storage: storage(), today: () => day.value, run, refresh });
	return { run, refresh, sweep };
}
const none = { expensesCreated: 0, offersExpired: 0 };
const day = { value: '2026-11-09' };

describe('daily sweep', () => {
	it('runs once a day however often the user navigates', async () => {
		day.value = '2026-11-09';
		const { run, sweep } = setup();
		await sweep();
		await sweep();
		expect(run).toHaveBeenCalledTimes(1);
		day.value = '2026-11-10';
		await sweep();
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('reloads the page data only when something changed', async () => {
		day.value = '2026-11-09';
		const quiet = setup();
		await quiet.sweep();
		expect(quiet.refresh).not.toHaveBeenCalled();
		const busy = setup({ expensesCreated: 1, offersExpired: 0 });
		await busy.sweep();
		expect(busy.refresh).toHaveBeenCalledTimes(1);
	});

	it('tries again on the next navigation after a failure', async () => {
		day.value = '2026-11-09';
		const run = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(none);
		const sweep = createDailySweep({
			storage: storage(),
			today: () => day.value,
			run,
			refresh: async () => undefined
		});
		await expect(sweep()).resolves.toBeUndefined();
		await sweep();
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('does not start a second run while one is in flight', async () => {
		day.value = '2026-11-09';
		const { run, sweep } = setup();
		await Promise.all([sweep(), sweep()]);
		expect(run).toHaveBeenCalledTimes(1);
	});
});
