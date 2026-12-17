import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSamplePreview, type SamplePreviewState } from './sample-preview';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

// A plain object: a real Response's blob() needs real ticks, which fake timers do not give.
const pdf = () =>
	({
		status: 200,
		ok: true,
		headers: new Headers(),
		blob: async () => new Blob(['%PDF'])
	}) as Response;
const failure = (status: number, headers: Record<string, string> = {}) =>
	({
		status,
		ok: false,
		headers: new Headers(headers),
		blob: async () => new Blob([])
	}) as Response;
const setup = (fetchPdf: (s: AbortSignal) => Promise<Response>) => {
	const urls: string[] = [];
	const revoked: string[] = [];
	const states: SamplePreviewState[] = [];
	const preview = createSamplePreview({
		fetchPdf,
		createUrl: () => {
			const url = `blob:${urls.length}`;
			urls.push(url);
			return url;
		},
		revokeUrl: (url) => revoked.push(url),
		onchange: (s) => states.push(s),
		delayMs: 100
	});
	return { preview, urls, revoked, states };
};

describe('createSamplePreview', () => {
	it('waits for the delay, then shows the PDF', async () => {
		const fetchPdf = vi.fn().mockImplementation(async () => pdf());
		const { preview } = setup(fetchPdf);
		preview.refresh();
		await vi.advanceTimersByTimeAsync(99);
		expect(fetchPdf).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		await vi.runAllTimersAsync();
		expect(fetchPdf).toHaveBeenCalledTimes(1);
		expect(preview.state).toEqual({ status: 'ready', url: 'blob:0' });
	});

	it('collapses a burst of saves into one request', async () => {
		const fetchPdf = vi.fn().mockImplementation(async () => pdf());
		const { preview } = setup(fetchPdf);
		preview.refresh();
		await vi.advanceTimersByTimeAsync(50);
		preview.refresh();
		await vi.runAllTimersAsync();
		expect(fetchPdf).toHaveBeenCalledTimes(1);
	});

	it('cancels a request that a newer save makes stale and ignores its answer', async () => {
		const resolvers: ((r: Response) => void)[] = [];
		const signals: AbortSignal[] = [];
		const fetchPdf = vi.fn().mockImplementation(
			(signal: AbortSignal) =>
				new Promise<Response>((resolve) => {
					signals.push(signal);
					resolvers.push(resolve);
				})
		);
		const { preview, urls } = setup(fetchPdf);
		preview.refresh();
		await vi.advanceTimersByTimeAsync(100);
		preview.refresh();
		await vi.advanceTimersByTimeAsync(100);
		expect(signals[0]?.aborted).toBe(true);
		resolvers[1]?.(pdf());
		await vi.runAllTimersAsync();
		resolvers[0]?.(pdf());
		await vi.runAllTimersAsync();
		expect(preview.state.status).toBe('ready');
		expect(urls).toHaveLength(1);
	});

	it('replaces the picture and frees the old one', async () => {
		const fetchPdf = vi.fn().mockImplementation(async () => pdf());
		const { preview, revoked } = setup(fetchPdf);
		preview.refresh();
		await vi.runAllTimersAsync();
		preview.refresh();
		await vi.runAllTimersAsync();
		expect(preview.state.url).toBe('blob:1');
		expect(revoked).toEqual(['blob:0']);
	});

	it('keeps the last picture and retries after a 429', async () => {
		const fetchPdf = vi
			.fn()
			.mockResolvedValueOnce(pdf())
			.mockResolvedValueOnce(failure(429, { 'retry-after': '2' }))
			.mockResolvedValueOnce(pdf());
		const { preview } = setup(fetchPdf);
		preview.refresh();
		await vi.runAllTimersAsync();
		preview.refresh();
		await vi.advanceTimersByTimeAsync(100);
		expect(preview.state).toEqual({ status: 'paused', url: 'blob:0' });
		await vi.advanceTimersByTimeAsync(2000);
		await vi.runAllTimersAsync();
		expect(preview.state).toEqual({ status: 'ready', url: 'blob:1' });
	});

	it('reports an error without losing the last picture', async () => {
		const fetchPdf = vi.fn().mockResolvedValueOnce(pdf()).mockResolvedValueOnce(failure(500));
		const { preview } = setup(fetchPdf);
		preview.refresh();
		await vi.runAllTimersAsync();
		preview.refresh();
		await vi.runAllTimersAsync();
		expect(preview.state).toEqual({ status: 'error', url: 'blob:0' });
	});

	it('dispose cancels and frees everything', async () => {
		const fetchPdf = vi.fn().mockImplementation(async () => pdf());
		const { preview, revoked } = setup(fetchPdf);
		preview.refresh();
		await vi.runAllTimersAsync();
		preview.refresh();
		preview.dispose();
		await vi.runAllTimersAsync();
		expect(fetchPdf).toHaveBeenCalledTimes(1);
		expect(revoked).toEqual(['blob:0']);
	});
});
