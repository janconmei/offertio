export type SamplePreviewStatus = 'idle' | 'loading' | 'ready' | 'paused' | 'error';

export interface SamplePreviewState {
	status: SamplePreviewStatus;
	url: string | null;
}

/**
 * The live PDF on the wizard's right side: re-rendered a moment after a save, always
 * from what is stored. A newer save cancels the request in flight; an old answer is
 * thrown away. When the rate limit answers 429 it keeps the last picture and retries.
 */
export interface SamplePreview {
	readonly state: SamplePreviewState;
	refresh(): void;
	dispose(): void;
}

export function createSamplePreview(options: {
	fetchPdf: (signal: AbortSignal) => Promise<Response>;
	createUrl: (blob: Blob) => string;
	revokeUrl: (url: string) => void;
	onchange?: (state: SamplePreviewState) => void;
	delayMs?: number;
}): SamplePreview {
	const delay = options.delayMs ?? 600;
	let state: SamplePreviewState = { status: 'idle', url: null };
	let timer: ReturnType<typeof setTimeout> | null = null;
	let controller: AbortController | null = null;
	let generation = 0;
	let disposed = false;

	const update = (next: Partial<SamplePreviewState>) => {
		state = { ...state, ...next };
		options.onchange?.(state);
	};

	const clearTimer = () => {
		if (timer) clearTimeout(timer);
		timer = null;
	};

	async function load(mine: number) {
		controller?.abort();
		const current = new AbortController();
		controller = current;
		update({ status: 'loading' });
		try {
			const response = await options.fetchPdf(current.signal);
			if (mine !== generation || disposed) return;
			if (response.status === 429) {
				const seconds = Number(response.headers.get('retry-after')) || 10;
				update({ status: 'paused' });
				clearTimer();
				timer = setTimeout(() => void load(generation), seconds * 1000);
				return;
			}
			if (!response.ok) {
				update({ status: 'error' });
				return;
			}
			const blob = await response.blob();
			if (mine !== generation || disposed) return;
			const url = options.createUrl(blob);
			if (state.url) options.revokeUrl(state.url);
			update({ status: 'ready', url });
		} catch {
			if (mine !== generation || disposed || current.signal.aborted) return;
			update({ status: 'error' });
		}
	}

	return {
		get state() {
			return state;
		},
		refresh() {
			if (disposed) return;
			generation += 1;
			const mine = generation;
			clearTimer();
			timer = setTimeout(() => void load(mine), delay);
		},
		dispose() {
			disposed = true;
			generation += 1;
			clearTimer();
			controller?.abort();
			if (state.url) options.revokeUrl(state.url);
		}
	};
}
