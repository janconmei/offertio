import { describe, expect, it } from 'vitest';
import { budgetUsage, openEntries, timeValue } from './time-import';

const entry = (date: string, minutes: number, overrides: Record<string, unknown> = {}) => ({
	id: `${date}-${minutes}`,
	date,
	durationMinutes: minutes,
	isBillable: true,
	documentLineId: null as string | null,
	...overrides
});

describe('openEntries()', () => {
	const entries = [
		entry('2026-03-03', 30),
		entry('2026-03-01', 60),
		entry('2026-03-02', 45, { isBillable: false }),
		entry('2026-03-04', 15, { documentLineId: 'line' })
	];

	it('keeps billable, unbilled entries oldest first', () => {
		expect(openEntries(entries, {}).map((e) => e.date)).toEqual(['2026-03-01', '2026-03-03']);
	});
	it('limits to the range, both ends included', () => {
		expect(openEntries(entries, { from: '2026-03-03' }).map((e) => e.date)).toEqual(['2026-03-03']);
		expect(openEntries(entries, { to: '2026-03-01' }).map((e) => e.date)).toEqual(['2026-03-01']);
		expect(openEntries(entries, { from: '2026-03-02', to: '2026-03-02' })).toEqual([]);
	});
	it('treats an empty field as no limit', () => {
		expect(openEntries(entries, { from: '', to: '' })).toHaveLength(2);
	});
});

describe('timeValue()', () => {
	it('is minutes times the hourly rate, in Rappen', () => {
		expect(timeValue(90, 15000)).toBe(22500);
		expect(timeValue(7, 10000)).toBe(1167);
		expect(timeValue(0, 15000)).toBe(0);
	});
});

describe('budgetUsage()', () => {
	it('counts every entry of the project against the budget, billed or not', () => {
		const entries = [
			entry('2026-03-01', 60),
			entry('2026-03-02', 30, { documentLineId: 'x', isBillable: false })
		];
		expect(budgetUsage(10, entries)).toEqual({
			usedMinutes: 90,
			budgetHours: 10,
			percent: 15,
			level: 'ok'
		});
	});
	it('warns above 75 and alarms above 90 percent', () => {
		expect(budgetUsage(10, [entry('2026-03-01', 451)])?.level).toBe('warning');
		expect(budgetUsage(10, [entry('2026-03-01', 541)])?.level).toBe('danger');
		expect(budgetUsage(10, [entry('2026-03-01', 450)])?.level).toBe('ok');
	});
	it('has nothing to say without a budget', () => {
		expect(budgetUsage(null, [entry('2026-03-01', 60)])).toBeNull();
		expect(budgetUsage(0, [entry('2026-03-01', 60)])).toBeNull();
	});
});
