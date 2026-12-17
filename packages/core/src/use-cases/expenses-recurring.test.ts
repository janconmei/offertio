import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import { rappen } from '../shared/money';
import { unwrap } from '../shared/result';
import { fixedClock } from '../ports/defaults';
import { seedOrganisation, testScope } from '../testing/fixtures';
import { testContext } from '../testing/in-memory';
import { createExpense, generateRecurringExpenses } from './expenses';

const scope = testScope();

describe('generateRecurringExpenses() under concurrency', () => {
	it('creates each occurrence once even when two sweeps run at the same time', async () => {
		const ctx = testContext({ clock: fixedClock('2026-03-15T10:00:00Z') });
		seedOrganisation(ctx);
		unwrap(
			await createExpense(ctx, scope, {
				category: 'software',
				vendor: 'Host',
				description: 'Server',
				amount: rappen(2000),
				date: isoDate('2026-02-01'),
				isRecurring: true,
				recurrenceInterval: 'monthly'
			})
		);
		const [a, b] = await Promise.all([
			generateRecurringExpenses(ctx, scope),
			generateRecurringExpenses(ctx, scope)
		]);
		const copies = (await ctx.repos.expenses.list(scope)).filter((e) => !e.isRecurring);
		// The template itself is the February booking; only March is due as a copy.
		expect(copies.map((e) => e.date).sort()).toEqual(['2026-03-01']);
		expect(unwrap(a).length + unwrap(b).length).toBe(1);
	});
});
