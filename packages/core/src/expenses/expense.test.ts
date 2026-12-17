import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import {
	ExpenseSchema,
	isRecurringTemplate,
	monthlyEquivalent,
	nextOccurrence,
	pendingOccurrences
} from './expense';

const base = {
	id: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e9f',
	organisationId: '018f3b2c-3f2a-7c1e-9d4b-2a5b6c7d8e00',
	createdAt: '2026-01-01T00:00:00Z',
	updatedAt: '2026-01-01T00:00:00Z',
	deletedAt: null,
	category: 'software',
	vendor: 'Adobe',
	description: 'Creative Cloud',
	amount: 6500,
	vatAmount: 487,
	date: '2026-01-31',
	receiptFileId: null,
	projectId: null,
	isRecurring: false,
	isPaused: false,
	recurrenceInterval: null,
	recurrenceEndDate: null,
	parentExpenseId: null
};

describe('ExpenseSchema', () => {
	it('accepts a one-off expense in Rappen', () => {
		expect(ExpenseSchema.safeParse(base).success).toBe(true);
	});

	it('requires an interval for recurring expenses and caps VAT at the amount', () => {
		expect(ExpenseSchema.safeParse({ ...base, isRecurring: true }).success).toBe(false);
		expect(
			ExpenseSchema.safeParse({ ...base, isRecurring: true, recurrenceInterval: 'monthly' }).success
		).toBe(true);
		expect(ExpenseSchema.safeParse({ ...base, vatAmount: 7000 }).success).toBe(false);
		expect(ExpenseSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
	});

	it('distinguishes templates from generated copies', () => {
		expect(isRecurringTemplate({ isRecurring: true, parentExpenseId: null })).toBe(true);
		expect(isRecurringTemplate({ isRecurring: false, parentExpenseId: base.id as never })).toBe(
			false
		);
	});
});

describe('nextOccurrence()', () => {
	it('keeps the anchor day and clamps to shorter months', () => {
		expect(nextOccurrence(isoDate('2026-01-31'), 'monthly', 31)).toBe('2026-02-28');
		expect(nextOccurrence(isoDate('2026-02-28'), 'monthly', 31)).toBe('2026-03-31');
		expect(nextOccurrence(isoDate('2026-11-30'), 'quarterly', 30)).toBe('2027-02-28');
		expect(nextOccurrence(isoDate('2024-02-29'), 'yearly', 29)).toBe('2025-02-28');
		expect(nextOccurrence(isoDate('2026-01-01'), 'weekly', 1)).toBe('2026-01-08');
	});
});

describe('pendingOccurrences()', () => {
	const template = {
		date: isoDate('2026-01-15'),
		isRecurring: true,
		isPaused: false,
		parentExpenseId: null,
		recurrenceInterval: 'monthly' as const,
		recurrenceEndDate: null
	};

	it('lists every due date after the template date up to today', () => {
		expect(pendingOccurrences(template, [], isoDate('2026-04-20'))).toEqual([
			'2026-02-15',
			'2026-03-15',
			'2026-04-15'
		]);
	});

	it('is idempotent against already generated copies', () => {
		expect(
			pendingOccurrences(
				template,
				[isoDate('2026-02-15'), isoDate('2026-03-15')],
				isoDate('2026-04-20')
			)
		).toEqual(['2026-04-15']);
	});

	it('never backfills dates before the latest booking', () => {
		expect(pendingOccurrences(template, [isoDate('2026-03-15')], isoDate('2026-04-20'))).toEqual([
			'2026-04-15'
		]);
	});

	it('treats a booking one day off as the same occurrence (old UTC dates)', () => {
		const shifted = [isoDate('2026-02-14'), isoDate('2026-03-14')];
		expect(pendingOccurrences(template, shifted, isoDate('2026-03-20'))).toEqual([]);
		expect(pendingOccurrences(template, shifted, isoDate('2026-04-20'))).toEqual(['2026-04-15']);
	});

	it('stops at the end date and yields nothing for one-off expenses', () => {
		expect(
			pendingOccurrences(
				{ ...template, recurrenceEndDate: isoDate('2026-03-01') },
				[],
				isoDate('2026-12-31')
			)
		).toEqual(['2026-02-15']);
		expect(
			pendingOccurrences({ ...template, isRecurring: false }, [], isoDate('2026-12-31'))
		).toEqual([]);
		expect(pendingOccurrences(template, [], isoDate('2026-01-20'))).toEqual([]);
	});
});

describe('monthlyEquivalent()', () => {
	it('uses the old dashboard factors', () => {
		expect(monthlyEquivalent(1000, 'weekly')).toBe(4330);
		expect(monthlyEquivalent(1000, 'monthly')).toBe(1000);
		expect(monthlyEquivalent(3000, 'quarterly')).toBe(1000);
		expect(monthlyEquivalent(12000, 'yearly')).toBe(1000);
	});
});
