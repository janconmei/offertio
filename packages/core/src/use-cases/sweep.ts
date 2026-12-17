import { ok, type Result } from '../shared/result';
import type { Scope, UseCaseContext } from '../ports';
import { expireOffers } from './documents/lifecycle';
import { generateRecurringExpenses } from './expenses';

export interface DailySweepResult {
	expensesCreated: number;
	offersExpired: number;
}

/**
 * The time-driven writes: due recurring expenses and overdue offers. An explicit
 * action of the client, because reading must never change data (a link preview on
 * hover is a read). Idempotent.
 */
export async function runDailySweep(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<DailySweepResult>> {
	const expenses = await generateRecurringExpenses(ctx, scope);
	if (!expenses.ok) return expenses;
	const offers = await expireOffers(ctx, scope);
	if (!offers.ok) return offers;
	return ok({ expensesCreated: expenses.value.length, offersExpired: offers.value.length });
}
