import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { expenseYearStats, isRunningTemplate, matchesExpenseSearch, nextDueDate } from './overview';

const expense = (
	date: string,
	amount: number,
	parent: string | null = null,
	recurring = false
) => ({
	date: isoDate(date),
	amount: rappen(amount),
	isRecurring: recurring,
	parentExpenseId: parent as never
});

describe('expenseYearStats()', () => {
	it('returns twelve months and adds up amounts and counts of the year only', () => {
		const stats = expenseYearStats(
			[expense('2026-01-05', 1000), expense('2026-01-20', 250), expense('2025-01-05', 999)],
			2026
		);
		expect(stats).toHaveLength(12);
		expect(stats.map((s) => s.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
		expect(stats[0]?.all).toEqual({ total: 1250, count: 2 });
		expect(stats[1]?.all).toEqual({ total: 0, count: 0 });
	});

	it('splits booked copies of a template from one-off expenses', () => {
		const [january] = expenseYearStats(
			[expense('2026-01-05', 1000), expense('2026-01-20', 250, 'template')],
			2026
		);
		expect(january?.recurring).toEqual({ total: 250, count: 1 });
		expect(january?.oneTime).toEqual({ total: 1000, count: 1 });
		expect(january?.all).toEqual({ total: 1250, count: 2 });
	});

	it('leaves the templates themselves out, they are only definitions', () => {
		const [january] = expenseYearStats([expense('2026-01-05', 1000, null, true)], 2026);
		expect(january?.all).toEqual({ total: 0, count: 0 });
	});
});

describe('nextDueDate()', () => {
	const template = {
		date: isoDate('2026-01-15'),
		isRecurring: true,
		isPaused: false,
		parentExpenseId: null,
		recurrenceInterval: 'monthly' as const,
		recurrenceEndDate: null
	};

	it('is the first date after the latest booking', () => {
		expect(nextDueDate(template, [isoDate('2026-03-15')], isoDate('2026-04-01'))).toBe(
			'2026-04-15'
		);
	});

	it('counts a date as booked once it has a copy, even today', () => {
		expect(nextDueDate(template, [isoDate('2026-04-15')], isoDate('2026-04-15'))).toBe(
			'2026-05-15'
		);
	});

	it('treats a copy one day early as that occurrence (old UTC dates)', () => {
		expect(nextDueDate(template, [isoDate('2026-03-14')], isoDate('2026-03-20'))).toBe(
			'2026-04-15'
		);
	});

	it('is today when today is due but not booked yet', () => {
		expect(nextDueDate(template, [isoDate('2026-03-15')], isoDate('2026-04-15'))).toBe(
			'2026-04-15'
		);
	});

	it('never shows a date in the past while the sweep has not run', () => {
		expect(nextDueDate(template, [], isoDate('2026-04-20'))).toBe('2026-05-15');
	});

	it('starts after the template date, like the sweep', () => {
		expect(nextDueDate(template, [], isoDate('2026-01-01'))).toBe('2026-02-15');
	});

	it('is null when paused, ended or not a template', () => {
		expect(nextDueDate({ ...template, isPaused: true }, [], isoDate('2026-04-01'))).toBeNull();
		expect(
			nextDueDate(
				{ ...template, recurrenceEndDate: isoDate('2026-03-20') },
				[isoDate('2026-03-15')],
				isoDate('2026-03-16')
			)
		).toBeNull();
		expect(nextDueDate({ ...template, isRecurring: false }, [], isoDate('2026-04-01'))).toBeNull();
	});
});

describe('isRunningTemplate()', () => {
	const running = { isPaused: false, recurrenceEndDate: null };

	it('is false for paused and for ended templates', () => {
		const today = isoDate('2026-04-01');
		expect(isRunningTemplate(running, today)).toBe(true);
		expect(isRunningTemplate({ ...running, isPaused: true }, today)).toBe(false);
		expect(isRunningTemplate({ ...running, recurrenceEndDate: today }, today)).toBe(true);
		expect(isRunningTemplate({ ...running, recurrenceEndDate: isoDate('2026-03-31') }, today)).toBe(
			false
		);
	});
});

describe('matchesExpenseSearch()', () => {
	const row = { vendor: 'Digitec', description: 'Monitor Büro' };

	it('finds vendor and description, ignoring case and outer spaces', () => {
		expect(matchesExpenseSearch(row, 'digi')).toBe(true);
		expect(matchesExpenseSearch(row, '  BÜRO ')).toBe(true);
		expect(matchesExpenseSearch(row, 'miete')).toBe(false);
	});
});
