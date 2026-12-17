import { addDays, isoDateParts, type IsoDate } from '../shared/dates';
import {
	isRecurringTemplate,
	nextOccurrence,
	type Expense,
	type RecurrenceInterval
} from './expense';

export interface ExpenseBucket {
	/** Sum of the gross amounts in Rappen. */
	total: number;
	count: number;
}

export interface ExpenseMonthStats {
	/** 1 to 12. */
	month: number;
	all: ExpenseBucket;
	/** Copies booked from a recurring template. */
	recurring: ExpenseBucket;
	oneTime: ExpenseBucket;
}

const emptyBucket = (): ExpenseBucket => ({ total: 0, count: 0 });

/** Monthly totals of one year. Templates are only definitions and do not count, as in the old app. */
export function expenseYearStats(
	expenses: readonly Pick<Expense, 'date' | 'amount' | 'isRecurring' | 'parentExpenseId'>[],
	year: number
): ExpenseMonthStats[] {
	const months = Array.from({ length: 12 }, (_, i) => ({
		month: i + 1,
		all: emptyBucket(),
		recurring: emptyBucket(),
		oneTime: emptyBucket()
	}));
	for (const expense of expenses) {
		if (expense.isRecurring) continue;
		const parts = isoDateParts(expense.date);
		if (parts.year !== year) continue;
		const stats = months[parts.month - 1]!;
		const kind = expense.parentExpenseId === null ? stats.oneTime : stats.recurring;
		for (const bucket of [stats.all, kind]) {
			bucket.total += expense.amount;
			bucket.count += 1;
		}
	}
	return months;
}

/**
 * The next date a running template books, for display only; the sweep stays the one that books
 * it. Uses the same rule as pendingOccurrences (decision 25): a date up to one day after the
 * latest booking counts as booked. A date the sweep has not reached yet is skipped when it lies
 * in the past, so the answer is never before today. Pass deleted copies in `existing` too.
 */
export function nextDueDate(
	template: Pick<
		Expense,
		| 'date'
		| 'recurrenceInterval'
		| 'recurrenceEndDate'
		| 'isRecurring'
		| 'isPaused'
		| 'parentExpenseId'
	>,
	existing: readonly IsoDate[],
	today: IsoDate
): IsoDate | null {
	if (!isRecurringTemplate(template) || template.isPaused || template.recurrenceInterval === null)
		return null;
	const interval: RecurrenceInterval = template.recurrenceInterval;
	const latest = existing.reduce((max, date) => (date > max ? date : max), template.date);
	const covered = addDays(latest, 1);
	const anchorDay = isoDateParts(template.date).day;
	let cursor = nextOccurrence(template.date, interval, anchorDay);
	// Weekly over decades stays far below this; it only guards against a corrupt date.
	for (let guard = 0; guard < 10_000; guard++) {
		if (template.recurrenceEndDate !== null && cursor > template.recurrenceEndDate) return null;
		if (cursor > covered && cursor >= today) return cursor;
		cursor = nextOccurrence(cursor, interval, anchorDay);
	}
	return null;
}

/** Still produces bookings: not paused and its end date, if any, has not passed. */
export function isRunningTemplate(
	template: Pick<Expense, 'isPaused' | 'recurrenceEndDate'>,
	today: IsoDate
): boolean {
	if (template.isPaused) return false;
	return template.recurrenceEndDate === null || template.recurrenceEndDate >= today;
}

/** Case-insensitive contains on vendor and description. */
export function matchesExpenseSearch(
	expense: Pick<Expense, 'vendor' | 'description'>,
	query: string
): boolean {
	const q = query.trim().toLowerCase();
	return (
		q === '' ||
		expense.vendor.toLowerCase().includes(q) ||
		expense.description.toLowerCase().includes(q)
	);
}
