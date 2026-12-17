import { beforeEach, describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import { seedOrganisation, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import {
	createExpense,
	deleteExpense,
	generateRecurringExpenses,
	getExpenseOverview,
	searchExpenses
} from './expenses';

const scope = testScope();
let ctx: ReturnType<typeof testContext>;

beforeEach(() => {
	ctx = testContext({ clock: fixedClock('2026-03-20T10:00:00Z') });
	seedOrganisation(ctx);
});

const add = (over: Partial<Parameters<typeof createExpense>[2]> = {}) =>
	createExpense(ctx, scope, {
		category: 'software',
		vendor: 'Hoster',
		description: 'Server',
		amount: rappen(1200),
		date: isoDate('2026-03-02'),
		...over
	}).then(unwrap);

describe('getExpenseOverview()', () => {
	it('defaults to the current year and adds up the booked expenses', async () => {
		await add({ date: isoDate('2026-02-10'), amount: rappen(500) });
		await add({ date: isoDate('2025-02-10') });
		const overview = unwrap(await getExpenseOverview(ctx, scope, {}));
		expect(overview.year).toBe(2026);
		expect(overview.months[1]?.all).toEqual({ total: 500, count: 1 });
	});

	it('reads the chosen year', async () => {
		await add({ date: isoDate('2025-02-10'), amount: rappen(700) });
		const overview = unwrap(await getExpenseOverview(ctx, scope, { year: 2025 }));
		expect(overview.months[1]?.oneTime).toEqual({ total: 700, count: 1 });
	});

	it('gives each template its next date and sums only the running ones per month', async () => {
		const monthly = await add({
			date: isoDate('2026-01-15'),
			isRecurring: true,
			recurrenceInterval: 'monthly'
		});
		await add({
			date: isoDate('2026-01-15'),
			amount: rappen(12000),
			isRecurring: true,
			recurrenceInterval: 'yearly'
		});
		await add({
			date: isoDate('2025-01-15'),
			isRecurring: true,
			recurrenceInterval: 'monthly',
			recurrenceEndDate: isoDate('2025-06-30')
		});
		unwrap(await generateRecurringExpenses(ctx, scope));
		const overview = unwrap(await getExpenseOverview(ctx, scope, {}));
		const entry = overview.templates.find((t) => t.expense.id === monthly.id);
		expect(entry?.nextDue).toBe('2026-04-15');
		expect(entry?.monthlyEquivalent).toBe(1200);
		expect(overview.activeTemplates).toBe(2);
		expect(overview.monthlyRecurring).toBe(1200 + 1000);
	});

	it('does not bring a deleted booking back as the next date', async () => {
		ctx = testContext({ clock: fixedClock('2026-03-15T10:00:00Z') });
		seedOrganisation(ctx);
		const template = await add({
			date: isoDate('2026-01-15'),
			isRecurring: true,
			recurrenceInterval: 'monthly'
		});
		const copies = unwrap(await generateRecurringExpenses(ctx, scope));
		const latest = copies.find((c) => c.date === '2026-03-15');
		unwrap(await deleteExpense(ctx, scope, { expenseId: latest!.id }));
		const overview = unwrap(await getExpenseOverview(ctx, scope, {}));
		const entry = overview.templates.find((t) => t.expense.id === template.id);
		expect(entry?.nextDue).toBe('2026-04-15');
	});

	it('never writes', async () => {
		await add({ date: isoDate('2026-01-15'), isRecurring: true, recurrenceInterval: 'monthly' });
		unwrap(await getExpenseOverview(ctx, scope, {}));
		expect(await ctx.repos.expenses.list(scope)).toHaveLength(1);
	});
});

describe('searchExpenses()', () => {
	it('searches every month, newest first, without the templates', async () => {
		await add({ vendor: 'Digitec', date: isoDate('2024-05-01') });
		await add({ description: 'Digitec Monitor', date: isoDate('2026-01-01') });
		await add({ vendor: 'Migros' });
		await add({
			vendor: 'Digitec Abo',
			isRecurring: true,
			recurrenceInterval: 'monthly'
		});
		const found = unwrap(await searchExpenses(ctx, scope, { query: 'digitec' }));
		expect(found.map((e) => e.date)).toEqual(['2026-01-01', '2024-05-01']);
	});
});
