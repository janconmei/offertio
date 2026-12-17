import { z } from 'zod';
import { addDays, isoDateFromParts, isoDateParts, type IsoDate } from '../shared/dates';
import {
	IsoDateSchema,
	NameSchema,
	NonNegativeRappenSchema,
	RappenSchema,
	UuidSchema
} from '../shared/schemas';
import { SoftDeletableSchema } from '../entities/base';

export const EXPENSE_CATEGORIES = [
	'office',
	'travel',
	'equipment',
	'software',
	'marketing',
	'insurance',
	'tax',
	'other'
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export const ExpenseCategorySchema = z.enum(EXPENSE_CATEGORIES);

export const RECURRENCE_INTERVALS = ['weekly', 'monthly', 'quarterly', 'yearly'] as const;
export type RecurrenceInterval = (typeof RECURRENCE_INTERVALS)[number];
export const RecurrenceIntervalSchema = z.enum(RECURRENCE_INTERVALS);

const ExpenseFieldsSchema = SoftDeletableSchema.extend({
	category: ExpenseCategorySchema,
	vendor: NameSchema,
	description: z.string().trim().min(1).max(10_000),
	/** Gross amount paid. */
	amount: RappenSchema.refine((n) => n > 0, { message: 'Amount must be positive' }),
	/** Input VAT for the effective method; ignored under the net tax rate method. */
	vatAmount: NonNegativeRappenSchema.nullable(),
	date: IsoDateSchema,
	receiptFileId: UuidSchema.nullable(),
	projectId: UuidSchema.nullable(),
	isRecurring: z.boolean(),
	/** Paused templates produce no new copies (docs/decisions.md, 4). */
	isPaused: z.boolean(),
	recurrenceInterval: RecurrenceIntervalSchema.nullable(),
	recurrenceEndDate: IsoDateSchema.nullable(),
	/** Set on the copies a recurring template produced. */
	parentExpenseId: UuidSchema.nullable()
});

export const ExpenseSchema = ExpenseFieldsSchema.superRefine((expense, ctx) => {
	if (expense.isRecurring && expense.recurrenceInterval === null) {
		ctx.addIssue({
			code: 'custom',
			path: ['recurrenceInterval'],
			message: 'Required for recurring expenses'
		});
	}
	if (expense.vatAmount !== null && expense.vatAmount > expense.amount) {
		ctx.addIssue({ code: 'custom', path: ['vatAmount'], message: 'Cannot exceed the amount' });
	}
	if (expense.isRecurring && expense.parentExpenseId !== null) {
		ctx.addIssue({
			code: 'custom',
			path: ['parentExpenseId'],
			message: 'A generated copy cannot be a template itself'
		});
	}
});
export type Expense = z.infer<typeof ExpenseSchema>;

/** Templates define the series; copies carry parentExpenseId. */
export function isRecurringTemplate(
	expense: Pick<Expense, 'isRecurring' | 'parentExpenseId'>
): boolean {
	return expense.isRecurring && expense.parentExpenseId === null;
}

/**
 * Next occurrence after `from`, keeping the template's day of month and clamping
 * to the last day of shorter months (31 Jan -> 28 Feb -> 31 Mar).
 */
export function nextOccurrence(
	from: IsoDate,
	interval: RecurrenceInterval,
	anchorDay: number
): IsoDate {
	if (interval === 'weekly') return addDays(from, 7);
	const { year, month } = isoDateParts(from);
	const monthsToAdd = interval === 'monthly' ? 1 : interval === 'quarterly' ? 3 : 12;
	const total = year * 12 + (month - 1) + monthsToAdd;
	const nextYear = Math.floor(total / 12);
	const nextMonth = (total % 12) + 1;
	const day = Math.min(anchorDay, daysInMonth(nextYear, nextMonth));
	return isoDateFromParts(nextYear, nextMonth, day);
}

/**
 * All occurrence dates of a template that are due on or before `today` and later than
 * its latest booking, so the generation is idempotent and never backfills. A date one
 * day after the latest booking counts as booked: the old app stored its copies through
 * toISOString(), which moved them to the previous day.
 */
export function pendingOccurrences(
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
): IsoDate[] {
	if (!isRecurringTemplate(template) || template.isPaused || template.recurrenceInterval === null)
		return [];
	const latest = existing.reduce((max, date) => (date > max ? date : max), template.date);
	const covered = addDays(latest, 1);
	const anchorDay = isoDateParts(template.date).day;
	const pending: IsoDate[] = [];
	let cursor = nextOccurrence(template.date, template.recurrenceInterval, anchorDay);
	let guard = 0;
	while (cursor <= today && guard++ < 1000) {
		if (template.recurrenceEndDate !== null && cursor > template.recurrenceEndDate) break;
		if (cursor > covered) pending.push(cursor);
		cursor = nextOccurrence(cursor, template.recurrenceInterval, anchorDay);
	}
	return pending;
}

/** Monthly equivalent of a recurring amount for dashboards (same factors as the old app). */
export function monthlyEquivalent(amount: number, interval: RecurrenceInterval): number {
	switch (interval) {
		case 'weekly':
			return Math.round(amount * 4.33);
		case 'monthly':
			return amount;
		case 'quarterly':
			return Math.round(amount / 3);
		case 'yearly':
			return Math.round(amount / 12);
	}
}

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
