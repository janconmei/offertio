import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '$lib/api/client';
import type { ImportPreview, ImportPreviewRow } from '$lib/api/types';
import {
	IMPORT_BURST,
	IMPORT_INTERVAL_MS,
	createPacer,
	decodeCsvBytes,
	estimateImportSeconds,
	importRequestCount,
	runImport
} from './import-run';

const row = (overrides: Partial<ImportPreviewRow>): ImportPreviewRow => ({
	row: 2,
	status: 'ok',
	label: 'Zeile',
	errors: [],
	input: { name: 'X' },
	target: null,
	...overrides
});

const preview = (rows: ImportPreviewRow[], kind: ImportPreview['kind'] = 'clients') =>
	({ kind, rowCount: rows.length, fileError: null, rows }) as ImportPreview;

const noPacing = { wait: async () => {} };

function collect() {
	const calls: { path: string; body: unknown }[] = [];
	const post = vi.fn(async (path: string, body?: unknown) => {
		calls.push({ path, body });
		return { id: `id-${calls.length}` };
	});
	return { calls, post };
}

const tooMany = () => new ApiError(429, { code: 'rate_limited', message: 'Too many requests' });

describe('createPacer', () => {
	it('lets the burst through at once, then one per interval', async () => {
		let now = 0;
		const sleeps: number[] = [];
		const pacer = createPacer({
			burst: 2,
			intervalMs: 1000,
			now: () => now,
			sleep: async (ms) => {
				sleeps.push(ms);
				now += ms;
			}
		});
		await pacer.wait();
		await pacer.wait();
		expect(sleeps).toEqual([]);
		await pacer.wait();
		await pacer.wait();
		expect(sleeps).toEqual([1000, 1000]);
	});

	it('recovers tokens over time, up to the burst', async () => {
		let now = 0;
		const sleep = vi.fn(async () => {});
		const pacer = createPacer({ burst: 2, intervalMs: 1000, now: () => now, sleep });
		await pacer.wait();
		await pacer.wait();
		now = 60_000;
		await pacer.wait();
		await pacer.wait();
		expect(sleep).not.toHaveBeenCalled();
	});

	it('stays within the server limit of 60 with 1 per second, for any import length', () => {
		// Budget after t seconds: 60 + t. Requests sent by then: burst + t / interval.
		expect(IMPORT_BURST).toBeLessThan(60);
		expect(IMPORT_INTERVAL_MS).toBeGreaterThanOrEqual(1000);
	});
});

describe('decodeCsvBytes', () => {
	const bytes = (values: number[]) => new Uint8Array(values).buffer;

	it('reads UTF-8', () => {
		expect(decodeCsvBytes(new TextEncoder().encode('Zürich').buffer as ArrayBuffer)).toBe('Zürich');
	});

	it('falls back to the Windows encoding Excel uses for plain CSV', () => {
		// "Zürich" in windows-1252: the ü is the single byte 0xFC, invalid as UTF-8.
		expect(decodeCsvBytes(bytes([0x5a, 0xfc, 0x72, 0x69, 0x63, 0x68]))).toBe('Zürich');
	});
});

describe('estimates', () => {
	it('is free within the burst and paced after it', () => {
		expect(estimateImportSeconds(40)).toBe(0);
		expect(estimateImportSeconds(41)).toBeCloseTo(1.1);
		expect(estimateImportSeconds(1040)).toBeCloseTo(1100);
	});

	it('counts the projects and tasks a time import has to create', () => {
		const target = { project: 'P', task: 'T', projectId: null, taskId: null };
		expect(
			importRequestCount(
				preview(
					[
						row({ target }),
						row({ target }),
						row({ target: { ...target, task: 'U' } }),
						row({ target: { ...target, project: 'Q', projectId: 'q1', taskId: 't1' } }),
						row({ status: 'error', input: null })
					],
					'time'
				)
			)
		).toBe(4 + 1 + 2);
	});

	it('counts no task for entries the file marks as without one', () => {
		const target = { project: 'P', task: '', projectId: 'p1', taskId: null };
		expect(importRequestCount(preview([row({ target })], 'time'))).toBe(1);
	});
});

describe('runImport', () => {
	it('posts ready rows to the create endpoint of their kind', async () => {
		for (const [kind, path] of [
			['clients', '/clients'],
			['items', '/catalog-items'],
			['expenses', '/expenses']
		] as const) {
			const { calls, post } = collect();
			const report = await runImport(preview([row({ input: { name: 'A' } })], kind), {
				post,
				pacer: noPacing
			});
			expect(calls).toEqual([{ path, body: { name: 'A' } }]);
			expect(report).toEqual({ created: 1, skipped: 0, failed: [], notProcessed: 0 });
		}
	});

	it('does not write invalid or known rows, and reports them', async () => {
		const { post } = collect();
		const report = await runImport(
			preview([
				row({ row: 2, status: 'duplicate' }),
				row({
					row: 3,
					status: 'error',
					label: 'Kaputt',
					input: null,
					errors: [
						{ column: 'name', message: 'Pflichtfeld' },
						{ column: 'city', message: 'Pflichtfeld' }
					]
				})
			]),
			{ post, pacer: noPacing }
		);
		expect(post).not.toHaveBeenCalled();
		expect(report).toEqual({
			created: 0,
			skipped: 1,
			failed: [{ row: 3, label: 'Kaputt', message: 'name: Pflichtfeld, city: Pflichtfeld' }],
			notProcessed: 0
		});
	});

	it('keeps going after a rejected row and reports the reason', async () => {
		const post = vi
			.fn()
			.mockRejectedValueOnce(new ApiError(400, { code: 'validation', message: 'nope' }))
			.mockResolvedValueOnce({ id: 'x' });
		const report = await runImport(
			preview([row({ row: 2, label: 'A' }), row({ row: 3, label: 'B' })]),
			{ post, pacer: noPacing }
		);
		expect(report.created).toBe(1);
		expect(report.failed).toEqual([
			{ row: 2, label: 'A', message: 'Die Eingaben sind unvollständig oder ungültig.' }
		]);
	});

	it('retries only a refused request, after waiting', async () => {
		const sleep = vi.fn(async () => {});
		const post = vi
			.fn()
			.mockRejectedValueOnce(tooMany())
			.mockRejectedValueOnce(tooMany())
			.mockResolvedValueOnce({ id: 'x' });
		const report = await runImport(preview([row({})]), { post, pacer: noPacing, sleep });
		expect(post).toHaveBeenCalledTimes(3);
		expect(sleep).toHaveBeenCalledTimes(2);
		expect(report.created).toBe(1);
	});

	it('stops retrying a refused row once the run is cancelled', async () => {
		let cancelled = false;
		const post = vi.fn(async () => {
			cancelled = true;
			throw new ApiError(429, { code: 'rate_limited', message: 'x' } as never);
		});
		await runImport(preview([row({})]), {
			post,
			pacer: noPacing,
			sleep: async () => {},
			cancelled: () => cancelled
		});
		expect(post).toHaveBeenCalledTimes(1);
	});

	it('gives up on a row after repeated refusals', async () => {
		const post = vi.fn().mockRejectedValue(tooMany());
		const report = await runImport(preview([row({})]), {
			post,
			pacer: noPacing,
			sleep: async () => {}
		});
		expect(post).toHaveBeenCalledTimes(6);
		expect(report.failed).toHaveLength(1);
	});

	it('never retries a broken connection, which may already have written the row', async () => {
		const post = vi.fn().mockRejectedValue(new TypeError('fetch failed'));
		const report = await runImport(preview([row({})]), { post, pacer: noPacing });
		expect(post).toHaveBeenCalledTimes(1);
		expect(report.failed[0]?.message).toBe('Keine Antwort vom Server. Bitte Eintrag prüfen.');
	});

	it('waits for the pacer before every request', async () => {
		const wait = vi.fn(async () => {});
		await runImport(preview([row({}), row({})]), { post: collect().post, pacer: { wait } });
		expect(wait).toHaveBeenCalledTimes(2);
	});

	it('stops when cancelled and says how much is left', async () => {
		let cancelled = false;
		const post = vi.fn(async () => {
			cancelled = true;
			return { id: 'x' };
		});
		const report = await runImport(preview([row({}), row({}), row({})]), {
			post,
			pacer: noPacing,
			cancelled: () => cancelled
		});
		expect(post).toHaveBeenCalledTimes(1);
		expect(report).toMatchObject({ created: 1, notProcessed: 2 });
	});

	it('reports progress per row', async () => {
		const seen: [number, number][] = [];
		await runImport(preview([row({}), row({ status: 'duplicate' }), row({})]), {
			post: collect().post,
			pacer: noPacing,
			onProgress: (done, total) => seen.push([done, total])
		});
		expect(seen).toEqual([
			[1, 2],
			[2, 2]
		]);
	});

	describe('time entries', () => {
		const entry = { date: '2026-02-21', durationMinutes: 30, isBillable: true };
		const target = { project: 'Web', task: 'Konzept', projectId: null, taskId: null };

		it('gives a new project the rate the file names', async () => {
			const { calls, post } = collect();
			await runImport(
				preview([row({ input: entry, target: { ...target, hourlyRate: 12050 } })], 'time'),
				{ post, pacer: noPacing }
			);
			expect(calls[0]).toEqual({
				path: '/projects',
				body: { name: 'Web', hourlyRate: 12050 }
			});
		});

		it('creates project and task once and links the entries', async () => {
			const { calls, post } = collect();
			const report = await runImport(
				preview(
					[
						row({ input: entry, target }),
						row({ input: entry, target }),
						row({ input: entry, target: { ...target, task: 'konzept' } })
					],
					'time'
				),
				{ post, pacer: noPacing }
			);
			expect(calls.map((c) => c.path)).toEqual([
				'/projects',
				'/projects/id-1/tasks',
				'/time-entries',
				'/time-entries',
				'/time-entries'
			]);
			expect(calls[0]?.body).toEqual({ name: 'Web' });
			expect(calls[1]?.body).toEqual({ name: 'Konzept' });
			expect(calls[2]?.body).toEqual({ ...entry, projectId: 'id-1', taskId: 'id-2' });
			expect(report.created).toBe(3);
		});

		it('books an entry the file marks as without a task on the project alone', async () => {
			const { calls, post } = collect();
			await runImport(
				preview([row({ input: entry, target: { ...target, projectId: 'p1', task: '' } })], 'time'),
				{ post, pacer: noPacing }
			);
			expect(calls).toEqual([{ path: '/time-entries', body: { ...entry, projectId: 'p1' } }]);
		});

		it('uses projects and tasks that already exist', async () => {
			const { calls, post } = collect();
			await runImport(
				preview(
					[row({ input: entry, target: { ...target, projectId: 'p1', taskId: 't1' } })],
					'time'
				),
				{ post, pacer: noPacing }
			);
			expect(calls).toEqual([
				{ path: '/time-entries', body: { ...entry, projectId: 'p1', taskId: 't1' } }
			]);
		});

		it('fails all rows of a project that could not be created, asking only once', async () => {
			const post = vi
				.fn()
				.mockRejectedValue(new ApiError(400, { code: 'validation', message: 'nope' }));
			const report = await runImport(
				preview(
					[row({ row: 2, input: entry, target }), row({ row: 3, input: entry, target })],
					'time'
				),
				{ post, pacer: noPacing }
			);
			expect(post).toHaveBeenCalledTimes(1);
			expect(report.failed.map((f) => f.row)).toEqual([2, 3]);
			expect(report.failed[0]?.message).toContain('Projekt «Web»');
		});
	});
});
