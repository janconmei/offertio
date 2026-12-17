export type AutosaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/**
 * Debounced save for one wizard step. One request at a time; typing during a save
 * sends again afterwards. `save` resolves false when it could not store anything.
 */
export interface Autosave {
	readonly state: AutosaveState;
	schedule(): void;
	/** Sends what is pending and waits for it; true when everything is stored. */
	flush(): Promise<boolean>;
	dispose(): void;
}

export function createAutosave(options: {
	save: () => Promise<boolean>;
	delayMs?: number;
	onstate?: (state: AutosaveState) => void;
}): Autosave {
	const delay = options.delayMs ?? 700;
	let state: AutosaveState = 'idle';
	let timer: ReturnType<typeof setTimeout> | null = null;
	let running: Promise<boolean> | null = null;
	let dirty = false;
	let lastOk = true;

	const setState = (next: AutosaveState) => {
		state = next;
		options.onstate?.(state);
	};

	const clearTimer = () => {
		if (timer) clearTimeout(timer);
		timer = null;
	};

	const run = (): Promise<boolean> => {
		if (running) return running;
		running = (async () => {
			try {
				do {
					dirty = false;
					setState('saving');
					try {
						lastOk = await options.save();
					} catch {
						lastOk = false;
					}
				} while (dirty && lastOk);
			} finally {
				running = null;
			}
			setState(lastOk ? 'saved' : 'error');
			return lastOk;
		})();
		return running;
	};

	return {
		get state() {
			return state;
		},
		schedule() {
			dirty = true;
			if (state !== 'saving') setState('dirty');
			clearTimer();
			timer = setTimeout(() => {
				timer = null;
				void run();
			}, delay);
		},
		async flush() {
			clearTimer();
			if (running) await running;
			if (dirty || state === 'dirty') return run();
			return lastOk;
		},
		dispose() {
			clearTimer();
			dirty = false;
		}
	};
}
