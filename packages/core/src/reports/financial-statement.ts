import { isoDateParts, isoDateYear } from '../shared/dates';
import {
	divideRoundHalfAwayFromZero,
	hasAtMostDecimals,
	percentOf,
	rappen,
	toHundredths
} from '../shared/money';
import type { Client } from '../entities/client';
import type { Organisation } from '../entities/organisation';
import type { Document, DocumentLine } from '../documents/document';
import { isRecurringTemplate, type Expense, type ExpenseCategory } from '../expenses/expense';
import type { Project, TimeEntry } from '../time/project';
import { VAT_RATES } from '../swiss/vat';
import type { RevenueEntry } from './revenue';

export type StatementVatSettings = Pick<
	Organisation,
	'vatLiable' | 'vatMethod' | 'netTaxRates' | 'vatAccountingBasis'
>;

export interface StatementInput {
	year: number;
	vat: StatementVatSettings;
	/** All years; the builder picks its own. */
	revenue: readonly RevenueEntry[];
	/** Every live document of the organisation, archived Vorgänge included. */
	documents: readonly Document[];
	/** Lines of the documents counted in `year`. */
	linesByDocument: ReadonlyMap<string, readonly DocumentLine[]>;
	clients: readonly Pick<Client, 'id' | 'name'>[];
	expenses: readonly Expense[];
	projects: readonly Pick<Project, 'id' | 'name' | 'hourlyRate'>[];
	/** Entries of `year`. */
	timeEntries: readonly Pick<TimeEntry, 'projectId' | 'durationMinutes' | 'isBillable'>[];
}

export interface MonthlyFigures {
	revenue: number;
	invoiceCount: number;
	expenses: number;
}

export interface CollectedVat {
	rate: number;
	base: number;
	amount: number;
}

export type StatementVat =
	| {
			method: 'effective';
			basis: 'agreed' | 'received';
			collected: CollectedVat[];
			totalCollected: number;
			paidOnExpenses: number;
			/** Positive: owed to the tax office. */
			net: number;
	  }
	| {
			method: 'net_tax_rate';
			basis: 'agreed' | 'received';
			/** Revenue including VAT on the accounting basis. */
			revenue: number;
			rates: number[];
			/** Null with two rates: nothing in the data says which revenue goes under which. */
			tax: number | null;
	  };

export interface ProjectTime {
	name: string;
	totalMinutes: number;
	billableMinutes: number;
	billableValue: number;
}

export interface FinancialStatement {
	year: number;
	/** All amounts in Rappen. */
	profitLoss: { revenue: number; expenses: number; result: number };
	paidInvoiceCount: number;
	expenseCount: number;
	monthly: MonthlyFigures[];
	revenueByClient: { clientName: string; invoiceCount: number; revenue: number }[];
	revenueByItem: { name: string; quantity: number; revenue: number }[];
	expensesByCategory: {
		category: ExpenseCategory;
		expenseCount: number;
		amount: number;
		vatAmount: number;
	}[];
	/** Null for an organisation that is not VAT liable. */
	vat: StatementVat | null;
	time: {
		totalMinutes: number;
		billableMinutes: number;
		billableValue: number;
		byProject: ProjectTime[];
	};
}

const monthIndex = (date: RevenueEntry['date']) => isoDateParts(date).month - 1;

function byClient(entries: readonly RevenueEntry[], clients: StatementInput['clients']) {
	const names = new Map(clients.map((c) => [c.id as string, c.name]));
	const totals = new Map<string, { invoiceCount: number; revenue: number }>();
	for (const entry of entries) {
		const current = totals.get(entry.clientId) ?? { invoiceCount: 0, revenue: 0 };
		if (entry.kind === 'invoice') current.invoiceCount += 1;
		current.revenue += entry.amount;
		totals.set(entry.clientId, current);
	}
	return [...totals]
		.map(([clientId, data]) => ({
			clientName: names.get(clientId) ?? 'Unbekannter Kunde',
			...data
		}))
		.sort((a, b) => b.revenue - a.revenue);
}

function byItem(
	entries: readonly RevenueEntry[],
	lines: StatementInput['linesByDocument']
): FinancialStatement['revenueByItem'] {
	const totals = new Map<string, { hundredths: number; revenue: number }>();
	for (const entry of entries) {
		const sign = entry.kind === 'credit_note' ? -1 : 1;
		for (const line of lines.get(entry.documentId) ?? []) {
			const current = totals.get(line.name) ?? { hundredths: 0, revenue: 0 };
			current.hundredths += sign * toHundredths(line.quantity);
			current.revenue += sign * line.lineTotal;
			totals.set(line.name, current);
		}
	}
	return [...totals]
		.map(([name, { hundredths, revenue }]) => ({ name, quantity: hundredths / 100, revenue }))
		.sort((a, b) => b.revenue - a.revenue);
}

function byCategory(expenses: readonly Expense[]): FinancialStatement['expensesByCategory'] {
	const totals = new Map<
		ExpenseCategory,
		{ expenseCount: number; amount: number; vatAmount: number }
	>();
	for (const expense of expenses) {
		const current = totals.get(expense.category) ?? { expenseCount: 0, amount: 0, vatAmount: 0 };
		current.expenseCount += 1;
		current.amount += expense.amount;
		current.vatAmount += expense.vatAmount ?? 0;
		totals.set(expense.category, current);
	}
	return [...totals]
		.map(([category, data]) => ({ category, ...data }))
		.sort((a, b) => b.amount - a.amount);
}

interface SignedDocument {
	document: Document;
	sign: 1 | -1;
}

/**
 * Which documents belong in the VAT settlement of the year. "Received" counts what
 * revenue counts (decision 22). "Agreed" counts every finalized invoice at its issue
 * date, paid or not, and the credit notes against those (docs/datenmodell.md, vat_accounting_basis).
 */
function documentsForVat(
	input: StatementInput,
	yearRevenue: readonly RevenueEntry[],
	basis: 'agreed' | 'received'
): SignedDocument[] {
	const byId = new Map(input.documents.map((d) => [d.id as string, d]));
	if (basis === 'received') {
		return yearRevenue.flatMap((entry): SignedDocument[] => {
			const document = byId.get(entry.documentId);
			return document ? [{ document, sign: entry.kind === 'invoice' ? 1 : -1 }] : [];
		});
	}
	const counted = input.documents.filter(
		(d) => d.finalizedAt !== null && d.status !== 'cancelled' && d.type === 'invoice'
	);
	const invoiceIds = new Set<string>(counted.map((d) => d.id));
	const result: SignedDocument[] = [];
	for (const document of counted) {
		if (isoDateYear(document.issueDate) === input.year) result.push({ document, sign: 1 });
	}
	for (const document of input.documents) {
		if (
			document.type === 'credit_note' &&
			document.finalizedAt !== null &&
			invoiceIds.has(document.correctsDocumentId) &&
			isoDateYear(document.issueDate) === input.year
		)
			result.push({ document, sign: -1 });
	}
	return result;
}

function effectiveVat(
	documents: readonly SignedDocument[],
	yearExpenses: readonly Expense[],
	basis: 'agreed' | 'received'
): StatementVat {
	const byRate = new Map<number, { base: number; amount: number }>();
	for (const { document, sign } of documents) {
		for (const entry of document.vatBreakdown) {
			const current = byRate.get(entry.rate) ?? { base: 0, amount: 0 };
			current.base += sign * entry.base;
			current.amount += sign * entry.amount;
			byRate.set(entry.rate, current);
		}
	}
	// The current rates always appear; 0 % and old rates only when something was booked.
	const standing: readonly number[] = VAT_RATES.filter((rate) => rate > 0);
	const others = [...byRate.keys()].filter((rate) => !standing.includes(rate));
	const collected = [
		...standing,
		...others.filter((rate) => (byRate.get(rate)?.amount ?? 0) !== 0)
	].map((rate) => ({ rate, ...(byRate.get(rate) ?? { base: 0, amount: 0 }) }));
	const totalCollected = collected.reduce((sum, c) => sum + c.amount, 0);
	const paidOnExpenses = yearExpenses.reduce((sum, e) => sum + (e.vatAmount ?? 0), 0);
	return {
		method: 'effective',
		basis,
		collected,
		totalCollected,
		paidOnExpenses,
		net: totalCollected - paidOnExpenses
	};
}

function netTaxVat(
	documents: readonly SignedDocument[],
	rates: readonly number[],
	basis: 'agreed' | 'received'
): StatementVat {
	const revenue = documents.reduce((sum, d) => sum + d.sign * d.document.total, 0);
	const [rate] = rates;
	const tax =
		rates.length === 1 && rate !== undefined && hasAtMostDecimals(rate, 2)
			? percentOf(rappen(revenue), rate)
			: null;
	return { method: 'net_tax_rate', basis, revenue, rates: [...rates], tax };
}

function vatSummary(
	input: StatementInput,
	yearRevenue: readonly RevenueEntry[],
	yearExpenses: readonly Expense[]
): StatementVat | null {
	if (!input.vat.vatLiable) return null;
	// The old app knew no basis and always went by payment.
	const basis = input.vat.vatAccountingBasis ?? 'received';
	const documents = documentsForVat(input, yearRevenue, basis);
	if (input.vat.vatMethod === 'net_tax_rate')
		return netTaxVat(documents, input.vat.netTaxRates ?? [], basis);
	return effectiveVat(documents, yearExpenses, basis);
}

function timeSummary(input: StatementInput): FinancialStatement['time'] {
	const projects = new Map(input.projects.map((p) => [p.id as string, p]));
	const perProject = new Map<string, { total: number; billable: number }>();
	let totalMinutes = 0;
	let billableMinutes = 0;
	for (const entry of input.timeEntries) {
		totalMinutes += entry.durationMinutes;
		if (entry.isBillable) billableMinutes += entry.durationMinutes;
		if (!projects.has(entry.projectId)) continue;
		const current = perProject.get(entry.projectId) ?? { total: 0, billable: 0 };
		current.total += entry.durationMinutes;
		if (entry.isBillable) current.billable += entry.durationMinutes;
		perProject.set(entry.projectId, current);
	}
	const byProject = [...perProject]
		.map(([projectId, { total, billable }]): ProjectTime => {
			const project = projects.get(projectId);
			const value = divideRoundHalfAwayFromZero(
				BigInt(billable) * BigInt(project?.hourlyRate ?? 0),
				60n
			);
			return {
				name: project?.name ?? '',
				totalMinutes: total,
				billableMinutes: billable,
				billableValue: Number(value)
			};
		})
		.sort((a, b) => b.billableValue - a.billableValue);
	return {
		totalMinutes,
		billableMinutes,
		billableValue: byProject.reduce((sum, p) => sum + p.billableValue, 0),
		byProject
	};
}

/**
 * The year in figures, as the old app's statement laid it out. Revenue follows decision
 * 22 throughout, so the statement and the analytics pages cannot disagree; only the VAT
 * section may count differently, as the organisation's accounting basis says.
 */
export function buildFinancialStatement(input: StatementInput): FinancialStatement {
	const yearRevenue = input.revenue.filter((e) => isoDateYear(e.date) === input.year);
	const yearExpenses = input.expenses.filter(
		(e) => !isRecurringTemplate(e) && isoDateYear(e.date) === input.year
	);

	const monthly = Array.from({ length: 12 }, (): MonthlyFigures => ({
		revenue: 0,
		invoiceCount: 0,
		expenses: 0
	}));
	for (const entry of yearRevenue) {
		const month = monthly[monthIndex(entry.date)] as MonthlyFigures;
		month.revenue += entry.amount;
		if (entry.kind === 'invoice') month.invoiceCount += 1;
	}
	for (const expense of yearExpenses) {
		(monthly[monthIndex(expense.date)] as MonthlyFigures).expenses += expense.amount;
	}

	const revenue = yearRevenue.reduce((sum, e) => sum + e.amount, 0);
	const expenses = yearExpenses.reduce((sum, e) => sum + e.amount, 0);

	return {
		year: input.year,
		profitLoss: { revenue, expenses, result: revenue - expenses },
		paidInvoiceCount: yearRevenue.filter((e) => e.kind === 'invoice').length,
		expenseCount: yearExpenses.length,
		monthly,
		revenueByClient: byClient(yearRevenue, input.clients),
		revenueByItem: byItem(yearRevenue, input.linesByDocument),
		expensesByCategory: byCategory(yearExpenses),
		vat: vatSummary(input, yearRevenue, yearExpenses),
		time: timeSummary(input)
	};
}
