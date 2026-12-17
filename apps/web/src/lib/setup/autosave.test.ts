import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosave } from './autosave';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('createAutosave', () => {
	it('waits until typing stops, then saves once', async () => {
		const save = vi.fn().mockResolvedValue(true);
		const autosave = createAutosave({ save, delayMs: 100 });
		autosave.schedule();
		await vi.advanceTimersByTimeAsync(50);
		autosave.schedule();
		await vi.advanceTimersByTimeAsync(99);
		expect(save).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(save).toHaveBeenCalledTimes(1);
		await vi.runAllTimersAsync();
		expect(autosave.state).toBe('saved');
	});

	it('flush sends at once and reports success', async () => {
		const save = vi.fn().mockResolvedValue(true);
		const autosave = createAutosave({ save, delayMs: 100 });
		autosave.schedule();
		await expect(autosave.flush()).resolves.toBe(true);
		expect(save).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(200);
		expect(save).toHaveBeenCalledTimes(1);
	});

	it('flush with nothing pending does not save again', async () => {
		const save = vi.fn().mockResolvedValue(true);
		const autosave = createAutosave({ save, delayMs: 100 });
		await expect(autosave.flush()).resolves.toBe(true);
		expect(save).not.toHaveBeenCalled();
	});

	it('runs one save at a time and repeats for typing during a save', async () => {
		let finish: (ok: boolean) => void = () => {};
		const save = vi
			.fn()
			.mockImplementation(() => new Promise<boolean>((resolve) => (finish = resolve)));
		const autosave = createAutosave({ save, delayMs: 10 });
		autosave.schedule();
		await vi.advanceTimersByTimeAsync(10);
		expect(save).toHaveBeenCalledTimes(1);
		autosave.schedule();
		await vi.advanceTimersByTimeAsync(10);
		expect(save).toHaveBeenCalledTimes(1); // still in flight
		finish(true);
		await vi.advanceTimersByTimeAsync(0);
		expect(save).toHaveBeenCalledTimes(2);
		finish(true);
		await vi.runAllTimersAsync();
		expect(autosave.state).toBe('saved');
	});

	it('reports a failed save and lets the caller retry', async () => {
		const save = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
		const autosave = createAutosave({ save, delayMs: 10 });
		autosave.schedule();
		await expect(autosave.flush()).resolves.toBe(false);
		expect(autosave.state).toBe('error');
		autosave.schedule();
		await expect(autosave.flush()).resolves.toBe(true);
	});

	it('treats a throwing save as failed', async () => {
		const autosave = createAutosave({
			save: () => Promise.reject(new Error('net')),
			delayMs: 10
		});
		autosave.schedule();
		await expect(autosave.flush()).resolves.toBe(false);
	});

	it('dispose cancels what is pending', async () => {
		const save = vi.fn().mockResolvedValue(true);
		const autosave = createAutosave({ save, delayMs: 10 });
		autosave.schedule();
		autosave.dispose();
		await vi.advanceTimersByTimeAsync(50);
		expect(save).not.toHaveBeenCalled();
	});
});
