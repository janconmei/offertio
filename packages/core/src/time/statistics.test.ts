import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { rappen } from '../shared/money';
import { yearStatisticsRows } from './statistics';

const A = '00000000-0000-7000-8000-00000000000a' as Uuid;
const B = '00000000-0000-7000-8000-00000000000b' as Uuid;

const projectA = { id: A, hourlyRate: rappen(15_000) };
const projectB = { id: B, hourlyRate: rappen(10_000) };

function entry(
	projectId: Uuid,
	date: string,
	durationMinutes: number,
	isBillable = true
): Parameters<typeof yearStatisticsRows>[0][number] {
	return { projectId, date: isoDate(date), durationMinutes, isBillable };
}

describe('yearStatisticsRows', () => {
	it('adds entries up per project and month', () => {
		const rows = yearStatisticsRows(
			[
				entry(A, '2026-03-02', 60),
				entry(A, '2026-03-20', 30),
				entry(A, '2026-11-01', 15),
				entry(B, '2026-03-05', 120)
			],
			[projectA, projectB]
		);
		expect(rows).toEqual([
			{ projectId: A, month: 3, minutes: 90, value: 22_500, entryCount: 2 },
			{ projectId: A, month: 11, minutes: 15, value: 3_750, entryCount: 1 },
			{ projectId: B, month: 3, minutes: 120, value: 20_000, entryCount: 1 }
		]);
	});

	it('counts non-billable time as time, but not as value', () => {
		const [row] = yearStatisticsRows(
			[entry(A, '2026-01-10', 60), entry(A, '2026-01-11', 60, false)],
			[projectA]
		);
		expect(row).toMatchObject({ minutes: 120, value: 15_000, entryCount: 2 });
	});

	it('rounds once per project and month, to whole Rappen', () => {
		const rows = yearStatisticsRows(
			[entry(A, '2026-02-01', 1), entry(A, '2026-02-02', 1), entry(A, '2026-02-03', 1)],
			[{ id: A, hourlyRate: rappen(12_345) }]
		);
		expect(rows[0]?.value).toBe(617);
		expect(Number.isInteger(rows[0]?.value)).toBe(true);
	});

	it('leaves out entries of projects it does not know', () => {
		expect(
			yearStatisticsRows(
				[entry('00000000-0000-7000-8000-00000000000c' as Uuid, '2026-01-01', 60)],
				[projectA]
			)
		).toEqual([]);
	});
});
