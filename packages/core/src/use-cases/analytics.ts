import { isoDate } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { ok, type Result } from '../shared/result';
import type { Scope, UseCaseContext } from '../ports';
import { buildAnalytics, type AnalyticsQuery, type AnalyticsReport } from '../reports/analytics';
import { loadLinesByDocument, loadRevenueData } from './revenue-data';

const WHOLE_HISTORY = { from: isoDate('2000-01-01'), to: isoDate('2099-12-31') };

/** The analytics page in one read. Only reads, so hover preloading is harmless. */
export async function analyticsReport(
	ctx: UseCaseContext,
	scope: Scope,
	query: AnalyticsQuery
): Promise<Result<AnalyticsReport>> {
	const range = {
		from: query.from ?? WHOLE_HISTORY.from,
		to: query.to ?? WHOLE_HISTORY.to
	};
	const [
		{ pipelines, payments, revenue },
		clients,
		projects,
		items,
		trashedItems,
		expenses,
		entries
	] = await Promise.all([
		loadRevenueData(ctx, scope),
		// Trashed clients and items keep their revenue, so they stay readable here.
		ctx.repos.clients.list(scope, { includeDeleted: true }),
		ctx.repos.projects.list(scope),
		ctx.repos.catalogItems.list(scope, { includeInactive: true }),
		ctx.repos.catalogItems.listDeleted(scope),
		ctx.repos.expenses.list(scope),
		ctx.repos.timeEntries.listBetween(scope, range.from, range.to)
	]);
	const counted = revenue
		.filter((e) => e.date >= range.from && e.date <= range.to)
		.map((e) => e.documentId as Uuid);
	return ok(
		buildAnalytics({
			query,
			today: ctx.clock.today(),
			pipelines,
			payments,
			linesByDocument: await loadLinesByDocument(ctx, scope, counted),
			clients,
			projects,
			catalogItems: [...items, ...trashedItems],
			expenses,
			timeEntries: entries
		})
	);
}
