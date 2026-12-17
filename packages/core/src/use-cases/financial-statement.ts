import { isoDate, isoDateYear } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import { domainError, err, ok, type Result } from '../shared/result';
import type { Document } from '../documents/document';
import type { Scope, UseCaseContext } from '../ports';
import { renderFinancialStatementPdf } from '../pdf/templates/financial-statement';
import { buildFinancialStatement } from '../reports/financial-statement';
import { statementYears, type RevenueEntry } from '../reports/revenue';
import { loadLinesByDocument, loadRevenueData } from './revenue-data';

function linesOfYear(
	ctx: UseCaseContext,
	scope: Scope,
	year: number,
	revenue: readonly RevenueEntry[]
) {
	const ids = revenue.filter((e) => isoDateYear(e.date) === year).map((e) => e.documentId as Uuid);
	return loadLinesByDocument(ctx, scope, ids);
}

async function loadLogo(ctx: UseCaseContext, scope: Scope, fileId: Uuid | null) {
	if (!fileId) return null;
	try {
		return (await ctx.files.get(scope, fileId))?.bytes ?? null;
	} catch {
		return null;
	}
}

/** Years the statement can be drawn up for. Reads only. */
export async function financialStatementYears(
	ctx: UseCaseContext,
	scope: Scope
): Promise<Result<number[]>> {
	const [{ revenue }, expenses] = await Promise.all([
		loadRevenueData(ctx, scope),
		ctx.repos.expenses.list(scope)
	]);
	return ok(statementYears(revenue, expenses, isoDateYear(ctx.clock.today())));
}

/**
 * The year-end statement, generated on demand and never stored: it only summarises
 * what the documents, payments, expenses and time entries already say.
 */
export async function financialStatementPdfBytes(
	ctx: UseCaseContext,
	scope: Scope,
	input: { year: number }
): Promise<Result<Uint8Array>> {
	const organisation = await ctx.repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));

	const { year } = input;
	const [{ documents, revenue }, clients, expenses, projects, timeEntries] = await Promise.all([
		loadRevenueData(ctx, scope),
		// Trashed clients keep their revenue, so their names stay readable here.
		ctx.repos.clients.list(scope, { includeDeleted: true }),
		ctx.repos.expenses.list(scope),
		ctx.repos.projects.list(scope),
		ctx.repos.timeEntries.listBetween(scope, isoDate(`${year}-01-01`), isoDate(`${year}-12-31`))
	]);
	const statement = buildFinancialStatement({
		year,
		vat: organisation,
		revenue,
		documents: documents as Document[],
		linesByDocument: await linesOfYear(ctx, scope, year, revenue),
		clients,
		expenses,
		projects,
		timeEntries
	});
	return renderFinancialStatementPdf({
		statement,
		organisation,
		logo: await loadLogo(ctx, scope, organisation.logoFileId),
		generatedAt: ctx.clock.now()
	});
}
