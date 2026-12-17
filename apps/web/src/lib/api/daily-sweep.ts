const KEY = 'offertio-daily-sweep';

export interface SweepResult {
	expensesCreated: number;
	offersExpired: number;
}

interface Dependencies {
	storage: Pick<Storage, 'getItem' | 'setItem'>;
	today: () => string;
	run: () => Promise<SweepResult>;
	refresh: () => Promise<unknown>;
}

/**
 * Books what is due by date (recurring expenses, expired offers) once per day and
 * tab, after a real navigation. Never part of a page load: those also run on hover.
 */
export function createDailySweep({ storage, today, run, refresh }: Dependencies) {
	let running = false;
	return async function sweep(): Promise<void> {
		if (running || read(storage) === today()) return;
		running = true;
		try {
			const result = await run();
			write(storage, today());
			if (result.expensesCreated + result.offersExpired > 0) await refresh();
		} catch {
			// Offline or a server hiccup: the next navigation tries again.
		} finally {
			running = false;
		}
	};
}

function read(storage: Dependencies['storage']): string | null {
	try {
		return storage.getItem(KEY);
	} catch {
		return null;
	}
}

function write(storage: Dependencies['storage'], value: string): void {
	try {
		storage.setItem(KEY, value);
	} catch {
		// Private mode: the sweep is idempotent, running again is harmless.
	}
}
