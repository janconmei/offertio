import { z } from 'zod';
import { isoDateFromParts, isoDateYear, toIsoDateTime, type IsoDate } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import {
	IsoDateSchema,
	NameSchema,
	NonNegativeRappenSchema,
	RappenSchema,
	UuidSchema
} from '../shared/schemas';
import {
	ExpenseCategorySchema,
	ExpenseSchema,
	RecurrenceIntervalSchema,
	isRecurringTemplate,
	monthlyEquivalent,
	pendingOccurrences,
	type Expense
} from '../expenses/expense';
import {
	expenseYearStats,
	isRunningTemplate,
	matchesExpenseSearch,
	nextDueDate,
	type ExpenseMonthStats
} from '../expenses/overview';
import type { Scope, UseCaseContext } from '../ports';
import { stripUndefined } from './master-data';
import { touch } from './shared';

export const CreateExpenseInputSchema = z.object({
	category: ExpenseCategorySchema,
	vendor: NameSchema,
	description: z.string().trim().min(1).max(10_000),
	amount: RappenSchema.refine((n) => n > 0, { message: 'Amount must be positive' }),
	vatAmount: NonNegativeRappenSchema.nullable().optional(),
	date: IsoDateSchema,
	receiptFileId: UuidSchema.nullable().optional(),
	projectId: UuidSchema.nullable().optional(),
	isRecurring: z.boolean().optional(),
	recurrenceInterval: RecurrenceIntervalSchema.nullable().optional(),
	recurrenceEndDate: IsoDateSchema.nullable().optional()
});
export type CreateExpenseInput = z.infer<typeof CreateExpenseInputSchema>;

export const UpdateExpenseInputSchema = CreateExpenseInputSchema.partial().extend({
	expenseId: UuidSchema,
	isPaused: z.boolean().optional()
});
export type UpdateExpenseInput = z.infer<typeof UpdateExpenseInputSchema>;

function validate(expense: Expense): Result<Expense> {
	const parsed = ExpenseSchema.safeParse(expense);
	if (!parsed.success) {
		return err(
			domainError('validation', 'Expense is inconsistent', {
				issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))
			})
		);
	}
	return ok(parsed.data);
}

async function checkProject(
	ctx: UseCaseContext,
	scope: Scope,
	projectId: Uuid | null
): Promise<Result<void>> {
	if (!projectId) return ok(undefined);
	const project = await ctx.repos.projects.findById(scope, projectId);
	if (!project || project.deletedAt !== null)
		return err(domainError('not_found', 'Project not found', { projectId }));
	return ok(undefined);
}

export async function createExpense(
	ctx: UseCaseContext,
	scope: Scope,
	input: CreateExpenseInput
): Promise<Result<Expense>> {
	const project = await checkProject(ctx, scope, input.projectId ?? null);
	if (!project.ok) return project;
	const now = toIsoDateTime(ctx.clock.now());
	const isRecurring = input.isRecurring ?? false;
	const expense = validate({
		id: ctx.ids.next(),
		organisationId: scope.organisationId,
		createdAt: now,
		updatedAt: now,
		deletedAt: null,
		category: input.category,
		vendor: input.vendor,
		description: input.description,
		amount: input.amount,
		vatAmount: input.vatAmount ?? null,
		date: input.date,
		receiptFileId: input.receiptFileId ?? null,
		projectId: input.projectId ?? null,
		isRecurring,
		isPaused: false,
		recurrenceInterval: isRecurring ? (input.recurrenceInterval ?? null) : null,
		recurrenceEndDate: isRecurring ? (input.recurrenceEndDate ?? null) : null,
		parentExpenseId: null
	});
	if (!expense.ok) return expense;
	await ctx.repos.expenses.insert(scope, expense.value);
	return expense;
}

export async function updateExpense(
	ctx: UseCaseContext,
	scope: Scope,
	input: UpdateExpenseInput
): Promise<Result<Expense>> {
	const current = await ctx.repos.expenses.findById(scope, input.expenseId);
	if (!current || current.deletedAt !== null)
		return err(domainError('not_found', 'Expense not found', { expenseId: input.expenseId }));
	const { expenseId, ...patch } = input;
	void expenseId;
	const merged = { ...current, ...stripUndefined(patch) };
	const project = await checkProject(ctx, scope, merged.projectId);
	if (!project.ok) return project;
	if (!merged.isRecurring) {
		merged.recurrenceInterval = null;
		merged.recurrenceEndDate = null;
		merged.isPaused = false;
	}
	const expense = validate(touch(ctx, merged));
	if (!expense.ok) return expense;
	await ctx.repos.expenses.update(scope, expense.value);
	return expense;
}

export async function deleteExpense(
	ctx: UseCaseContext,
	scope: Scope,
	input: { expenseId: Uuid }
): Promise<Result<Expense>> {
	const current = await ctx.repos.expenses.findById(scope, input.expenseId);
	if (!current || current.deletedAt !== null)
		return err(domainError('not_found', 'Expense not found', { expenseId: input.expenseId }));
	const stamped = touch(ctx, { ...current, deletedAt: toIsoDateTime(ctx.clock.now()) });
	await ctx.repos.expenses.update(scope, stamped);
	return ok(stamped);
}

/**
 * Creates the copies of every recurring template that are due up to today.
 * Idempotent: existing copies (by date) are skipped, so this can run on every
 * visit of the expenses page like the old app did.
 */
export async function generateRecurringExpenses(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<Expense[]>> {
	const today = ctx.clock.today();
	const created: Expense[] = [];
	for (const template of await ctx.repos.expenses.listRecurringTemplates(scope)) {
		if (!isRecurringTemplate(template)) continue;
		const children = await ctx.repos.expenses.listChildren(scope, template.id);
		const existing = children.map((c) => c.date);
		for (const date of pendingOccurrences(template, existing, today)) {
			const now = toIsoDateTime(ctx.clock.now());
			const copy: Expense = {
				...template,
				id: ctx.ids.next(),
				createdAt: now,
				updatedAt: now,
				deletedAt: null,
				date,
				receiptFileId: null,
				isRecurring: false,
				isPaused: false,
				recurrenceInterval: null,
				recurrenceEndDate: null,
				parentExpenseId: template.id
			};
			if (await ctx.repos.expenses.insertOccurrence(scope, copy)) created.push(copy);
		}
	}
	return ok(created);
}

export interface ExpenseTemplateOverview {
	expense: Expense;
	/** Rappen per month, same factors as the dashboard. */
	monthlyEquivalent: number;
	/** null when the template is paused or has ended. */
	nextDue: IsoDate | null;
}

export interface ExpenseOverview {
	year: number;
	months: ExpenseMonthStats[];
	templates: ExpenseTemplateOverview[];
	/** Templates that still produce bookings. */
	activeTemplates: number;
	/** Monthly equivalent of those templates, in Rappen. */
	monthlyRecurring: number;
}

/** Figures of the expenses page: one year of bookings plus the recurring templates. Reads only. */
export async function getExpenseOverview(
	ctx: UseCaseContext,
	scope: Scope,
	input: { year?: number | undefined }
): Promise<Result<ExpenseOverview>> {
	const today = ctx.clock.today();
	const year = input.year ?? isoDateYear(today);
	const [expenses, templates, occurrences] = await Promise.all([
		ctx.repos.expenses.list(scope, {
			from: isoDateFromParts(year, 1, 1),
			to: isoDateFromParts(year, 12, 31)
		}),
		ctx.repos.expenses.listRecurringTemplates(scope),
		ctx.repos.expenses.listOccurrenceDates(scope)
	]);
	const datesByTemplate = new Map<Uuid, IsoDate[]>();
	for (const copy of occurrences) {
		const dates = datesByTemplate.get(copy.parentExpenseId) ?? [];
		dates.push(copy.date);
		datesByTemplate.set(copy.parentExpenseId, dates);
	}
	const entries = templates.map((expense) => ({
		expense,
		monthlyEquivalent: expense.recurrenceInterval
			? monthlyEquivalent(expense.amount, expense.recurrenceInterval)
			: 0,
		nextDue: nextDueDate(expense, datesByTemplate.get(expense.id) ?? [], today)
	}));
	const running = entries.filter((t) => isRunningTemplate(t.expense, today));
	return ok({
		year,
		months: expenseYearStats(expenses, year),
		templates: entries,
		activeTemplates: running.length,
		monthlyRecurring: running.reduce((sum, t) => sum + t.monthlyEquivalent, 0)
	});
}

/** Booked expenses of every month that match the text, newest first. Templates are not bookings. */
export async function searchExpenses(
	ctx: UseCaseContext,
	scope: Scope,
	input: { query: string }
): Promise<Result<Expense[]>> {
	const expenses = await ctx.repos.expenses.list(scope);
	return ok(expenses.filter((e) => !e.isRecurring && matchesExpenseSearch(e, input.query)));
}
