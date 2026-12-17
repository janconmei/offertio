import { describe, expect, it } from 'vitest';
import { isoDate } from '../shared/dates';
import type { Uuid } from '../shared/ids';
import type { Document, DocumentLine } from '../documents/document';
import type { Payment } from '../documents/payment';
import type { Client } from '../entities/client';
import type { CatalogItem } from '../entities/catalog-item';
import type { Expense } from '../expenses/expense';
import type { Project, TimeEntry } from '../time/project';
import { AnalyticsQuerySchema, buildAnalytics, type AnalyticsInput } from './analytics';

const id = (value: string) => value as Uuid;
const today = isoDate('2026-11-10');
const YEAR = { from: isoDate('2026-01-01'), to: isoDate('2026-12-31') };

function invoice(
	docId: string,
	status: string,
	total: number,
	issue = '2026-03-01',
	due = '2026-12-31'
): Document {
	return {
		id: id(docId),
		type: 'invoice',
		status,
		total,
		issueDate: isoDate(issue),
		dueDate: isoDate(due),
		finalizedAt: status === 'draft' ? null : '2026-03-01T10:00:00Z',
		deletedAt: null
	} as unknown as Document;
}

function offer(docId: string, status: string, issue = '2026-02-01', valid = '2026-12-31') {
	return {
		id: id(docId),
		type: 'offer',
		status,
		total: 1000,
		issueDate: isoDate(issue),
		validUntil: isoDate(valid),
		finalizedAt: status === 'draft' ? null : '2026-02-01T10:00:00Z',
		deletedAt: null
	} as unknown as Document;
}

function creditNote(docId: string, corrects: string, total: number, issue: string): Document {
	return {
		id: id(docId),
		type: 'credit_note',
		status: 'issued',
		total,
		issueDate: isoDate(issue),
		correctsDocumentId: id(corrects),
		finalizedAt: `${issue}T10:00:00Z`,
		deletedAt: null
	} as unknown as Document;
}

const payment = (documentId: string, amount: number, paidOn: string) =>
	({
		id: id(`${documentId}-${paidOn}`),
		documentId: id(documentId),
		amount,
		paidOn: isoDate(paidOn)
	}) as unknown as Payment;

const pipeline = (clientId: string, documents: Document[], archivedAt: string | null = null) => ({
	pipeline: { clientId, archivedAt },
	documents
});

const line = (documentId: string, name: string, lineTotal: number, quantity = 1, itemId?: string) =>
	({
		documentId: id(documentId),
		name,
		lineTotal,
		quantity,
		catalogItemId: itemId ? id(itemId) : null
	}) as unknown as DocumentLine;

const client = (
	clientId: string,
	name: string,
	type: 'company' | 'individual' = 'company',
	deletedAt: string | null = null
) => ({ id: id(clientId), name, type, deletedAt }) as unknown as Client;

const expense = (
	vendor: string,
	category: string,
	amount: number,
	date: string,
	recurring = false
) =>
	({
		id: id(vendor + date),
		vendor,
		category,
		amount,
		date: isoDate(date),
		isRecurring: recurring,
		parentExpenseId: null
	}) as unknown as Expense;

const entry = (projectId: string, minutes: number, date: string, billable = true) =>
	({
		projectId: id(projectId),
		durationMinutes: minutes,
		date: isoDate(date),
		isBillable: billable
	}) as unknown as TimeEntry;

const project = (projectId: string, name: string, isActive = true) =>
	({ id: id(projectId), name, isActive }) as unknown as Project;

const item = (itemId: string, type: 'product' | 'service') =>
	({ id: id(itemId), type }) as unknown as CatalogItem;

function input(overrides: Partial<AnalyticsInput> = {}): AnalyticsInput {
	return {
		query: YEAR,
		today,
		pipelines: [],
		payments: [],
		linesByDocument: new Map(),
		clients: [],
		projects: [],
		catalogItems: [],
		expenses: [],
		timeEntries: [],
		...overrides
	};
}

describe('AnalyticsQuerySchema', () => {
	it('takes both bounds or neither, in order', () => {
		expect(AnalyticsQuerySchema.safeParse({}).success).toBe(true);
		expect(AnalyticsQuerySchema.safeParse({ from: '2026-01-01', to: '2026-02-01' }).success).toBe(
			true
		);
		expect(AnalyticsQuerySchema.safeParse({ from: '2026-01-01' }).success).toBe(false);
		expect(AnalyticsQuerySchema.safeParse({ from: '2026-03-01', to: '2026-02-01' }).success).toBe(
			false
		);
	});
});

describe('buildAnalytics buckets', () => {
	it('gives one bucket per month of a year', () => {
		const report = buildAnalytics(input());
		expect(report.unit).toBe('month');
		expect(report.buckets).toHaveLength(12);
		expect(report.buckets[0]).toBe('2026-01');
	});

	it('spans a period across the turn of a year', () => {
		const report = buildAnalytics(
			input({ query: { from: isoDate('2025-12-01'), to: isoDate('2026-11-10') } })
		);
		expect(report.buckets).toHaveLength(12);
		expect(report.buckets[0]).toBe('2025-12');
		expect(report.buckets.at(-1)).toBe('2026-11');
	});

	it('switches to years beyond two years', () => {
		const report = buildAnalytics(
			input({ query: { from: isoDate('2020-05-01'), to: isoDate('2026-02-01') } })
		);
		expect(report.unit).toBe('year');
		expect(report.buckets).toEqual(['2020', '2021', '2022', '2023', '2024', '2025', '2026']);
	});

	it('covers the whole history without a period, without gaps', () => {
		const report = buildAnalytics(
			input({ query: {}, expenses: [expense('Old', 'office', 500, '2022-06-01')] })
		);
		expect(report.unit).toBe('year');
		expect(report.buckets).toEqual(['2022', '2023', '2024', '2025', '2026']);
		expect(report.expenses.byBucket[0]).toBe(500);
	});
});

describe('buildAnalytics revenue', () => {
	const paid = invoice('inv-1', 'paid', 10_000);
	const pipelines = [pipeline('c-1', [paid])];
	const payments = [payment('inv-1', 10_000, '2026-04-15')];

	it('counts a paid invoice at its last payment, less the credit notes (Entscheidung 22)', () => {
		const report = buildAnalytics(
			input({
				pipelines: [pipeline('c-1', [paid, creditNote('cn-1', 'inv-1', 2_500, '2026-05-20')])],
				payments,
				clients: [client('c-1', 'Beispiel AG')]
			})
		);
		expect(report.kpis.revenue).toBe(7_500);
		expect(report.kpis.paidInvoices).toBe(1);
		expect(report.kpis.hasCreditNotes).toBe(true);
		expect(report.revenue.byBucket[3]).toBe(10_000);
		expect(report.revenue.byBucket[4]).toBe(-2_500);
		expect(report.revenue.byClient).toEqual([{ id: 'c-1', name: 'Beispiel AG', value: 7_500 }]);
	});

	it('leaves revenue of other periods out', () => {
		const report = buildAnalytics(
			input({
				pipelines,
				payments,
				query: { from: isoDate('2026-06-01'), to: isoDate('2026-06-30') }
			})
		);
		expect(report.kpis.revenue).toBe(0);
	});

	it('filters only its own section by client: the key figures stay whole', () => {
		const other = invoice('inv-2', 'paid', 4_000);
		const report = buildAnalytics(
			input({
				query: { ...YEAR, clientId: id('c-2') },
				pipelines: [pipeline('c-1', [paid]), pipeline('c-2', [other])],
				payments: [...payments, payment('inv-2', 4_000, '2026-04-20')]
			})
		);
		expect(report.kpis.revenue).toBe(14_000);
		expect(report.revenue.byBucket[3]).toBe(4_000);
		expect(report.revenue.byClient.map((c) => c.id)).toEqual(['c-2']);
		expect(report.revenue.paid[3]).toBe(4_000);
		expect(report.clients.byRevenue.map((c) => c.id)).toEqual(['c-1', 'c-2']);
	});

	it('adds up revenue per item by name, credit notes reducing it', () => {
		const report = buildAnalytics(
			input({
				pipelines: [pipeline('c-1', [paid, creditNote('cn-1', 'inv-1', 1_000, '2026-05-20')])],
				payments,
				linesByDocument: new Map([
					['inv-1', [line('inv-1', 'Beratung', 8_000, 8), line('inv-1', 'Hosting', 2_000)]],
					['cn-1', [line('cn-1', 'Beratung', 1_000, 1)]]
				])
			})
		);
		expect(report.revenue.byItem).toEqual([
			{ name: 'Beratung', value: 7_000 },
			{ name: 'Hosting', value: 2_000 }
		]);
		expect(report.items.usage).toEqual([
			{ name: 'Beratung', value: 7 },
			{ name: 'Hosting', value: 1 }
		]);
	});

	it('splits products and services through the catalog; free lines stay out', () => {
		const report = buildAnalytics(
			input({
				pipelines,
				payments,
				catalogItems: [item('i-1', 'product'), item('i-2', 'service')],
				linesByDocument: new Map([
					[
						'inv-1',
						[
							line('inv-1', 'Gerät', 6_000, 1, 'i-1'),
							line('inv-1', 'Support', 3_000, 1, 'i-2'),
							line('inv-1', 'Frei', 1_000)
						]
					]
				])
			})
		);
		expect(report.items.product).toBe(6_000);
		expect(report.items.service).toBe(3_000);
	});
});

describe('buildAnalytics cash flow and open invoices', () => {
	it('compares what was invoiced with what came in', () => {
		const a = invoice('a', 'partially_paid', 10_000, '2026-01-15');
		const report = buildAnalytics(
			input({
				pipelines: [
					pipeline('c-1', [
						a,
						invoice('draft', 'draft', 999, '2026-01-20'),
						invoice('void', 'cancelled', 888, '2026-01-21'),
						creditNote('cn', 'a', 1_500, '2026-02-10')
					])
				],
				payments: [payment('a', 4_000, '2026-02-01')]
			})
		);
		expect(report.revenue.invoiced[0]).toBe(10_000);
		expect(report.revenue.invoiced[1]).toBe(-1_500);
		expect(report.revenue.paid[1]).toBe(4_000);
	});

	it('leaves payments outside the period out of the paid series', () => {
		const a = invoice('a', 'partially_paid', 10_000, '2026-02-15');
		const report = buildAnalytics(
			input({
				query: { from: isoDate('2026-02-10'), to: isoDate('2026-03-20') },
				pipelines: [pipeline('c-1', [a])],
				payments: [payment('a', 4_000, '2026-02-05'), payment('a', 1_000, '2026-02-12')]
			})
		);
		expect(report.revenue.paid[0]).toBe(1_000);
	});

	it('counts open invoices of every period, without archived Vorgänge, as the dashboard does', () => {
		const report = buildAnalytics(
			input({
				query: { from: isoDate('2026-06-01'), to: isoDate('2026-06-30') },
				pipelines: [
					pipeline('c-1', [invoice('open', 'partially_paid', 10_000, '2025-01-01')]),
					pipeline('c-2', [invoice('arch', 'sent', 5_000)], '2026-02-01T00:00:00Z')
				],
				payments: [payment('open', 3_000, '2025-02-01')]
			})
		);
		expect(report.kpis.outstanding).toBe(7_000);
		expect(report.kpis.openInvoices).toBe(1);
	});

	it('counts invoice states with overdue derived, never stored', () => {
		const report = buildAnalytics(
			input({
				pipelines: [
					pipeline('c-1', [
						invoice('late', 'sent', 1, '2026-02-01', '2026-03-01'),
						invoice('ok', 'sent', 1, '2026-02-01', '2026-12-31'),
						invoice('done', 'paid', 1, '2026-02-01')
					])
				]
			})
		);
		expect(report.revenue.invoiceStatus).toEqual([
			{ status: 'sent', count: 1 },
			{ status: 'overdue', count: 1 },
			{ status: 'paid', count: 1 }
		]);
	});
});

describe('buildAnalytics expenses, time, clients, offers', () => {
	it('sums expenses by category and vendor, without recurring templates', () => {
		const report = buildAnalytics(
			input({
				expenses: [
					expense('Swisscom', 'office', 3_000, '2026-02-01'),
					expense('Swisscom', 'office', 1_000, '2026-03-01'),
					expense('SBB', 'travel', 2_000, '2026-03-05'),
					expense('Vorlage', 'software', 9_999, '2026-01-01', true)
				]
			})
		);
		expect(report.kpis.expenses).toBe(6_000);
		expect(report.expenses.byCategory).toEqual([
			{ category: 'office', value: 4_000 },
			{ category: 'travel', value: 2_000 }
		]);
		expect(report.expenses.topVendors[0]).toEqual({ name: 'Swisscom', value: 4_000 });
	});

	it('filters the expense section by category only', () => {
		const report = buildAnalytics(
			input({
				query: { ...YEAR, category: 'travel' },
				expenses: [
					expense('Swisscom', 'office', 3_000, '2026-02-01'),
					expense('SBB', 'travel', 2_000, '2026-03-05')
				]
			})
		);
		expect(report.kpis.expenses).toBe(5_000);
		expect(report.expenses.byBucket[1]).toBe(0);
		expect(report.expenses.byBucket[2]).toBe(2_000);
		expect(report.expenses.topVendors.map((v) => v.name)).toEqual(['SBB']);
	});

	it('adds up time per project and filters the time section by project', () => {
		const projects = [project('p-1', 'Website'), project('p-2', 'App', false)];
		const timeEntries = [entry('p-1', 60, '2026-02-01'), entry('p-2', 180, '2026-03-01', false)];
		const all = buildAnalytics(input({ projects, timeEntries }));
		expect(all.kpis.minutes).toBe(240);
		expect(all.kpis.billableMinutes).toBe(60);
		expect(all.kpis.activeProjects).toBe(1);
		expect(all.time.byProject).toEqual([
			{ id: 'p-2', name: 'App', value: 180 },
			{ id: 'p-1', name: 'Website', value: 60 }
		]);
		const one = buildAnalytics(
			input({ projects, timeEntries, query: { ...YEAR, projectId: id('p-1') } })
		);
		expect(one.kpis.minutes).toBe(240);
		expect(one.time.byBucket[1]).toBe(60);
		expect(one.time.byBucket[2]).toBe(0);
		expect(one.time.byProject.map((p) => p.id)).toEqual(['p-1']);
	});

	it('counts live clients by type', () => {
		const report = buildAnalytics(
			input({
				clients: [
					client('a', 'A'),
					client('b', 'B', 'individual'),
					client('c', 'C', 'individual'),
					client('d', 'D', 'company', '2026-01-01')
				]
			})
		);
		expect(report.clients).toEqual({ companies: 1, individuals: 2, byRevenue: [] });
		expect(report.options.clients.map((c) => c.name)).toEqual(['A', 'B', 'C']);
	});

	it('keeps the names of trashed clients readable in the results', () => {
		const report = buildAnalytics(
			input({
				pipelines: [pipeline('gone', [invoice('x', 'paid', 500)])],
				payments: [payment('x', 500, '2026-04-01')],
				clients: [client('gone', 'Ehemalig GmbH', 'company', '2026-05-01')]
			})
		);
		expect(report.revenue.byClient[0]?.name).toBe('Ehemalig GmbH');
	});

	it('reads the offer funnel and states from the offers of the period', () => {
		const report = buildAnalytics(
			input({
				pipelines: [
					pipeline('c-1', [
						offer('a', 'draft'),
						offer('b', 'sent'),
						offer('c', 'accepted'),
						offer('d', 'rejected'),
						offer('e', 'sent', '2026-02-01', '2026-03-01'),
						offer('old', 'accepted', '2024-01-01')
					])
				]
			})
		);
		expect(report.pipeline.funnel).toEqual({ created: 5, sent: 4, accepted: 1 });
		expect(report.kpis.offers).toBe(4);
		expect(report.kpis.offersAccepted).toBe(1);
		expect(report.kpis.offersDeclined).toBe(2);
		expect(report.pipeline.offerStatus).toEqual([
			{ status: 'draft', count: 1 },
			{ status: 'sent', count: 1 },
			{ status: 'accepted', count: 1 },
			{ status: 'rejected', count: 1 },
			{ status: 'expired', count: 1 }
		]);
	});

	it('offers every year with data, plus the last three', () => {
		const report = buildAnalytics(
			input({ pipelines: [pipeline('c-1', [invoice('x', 'sent', 1, '2021-05-01')])] })
		);
		expect(report.years).toEqual([2021, 2024, 2025, 2026]);
	});
});
