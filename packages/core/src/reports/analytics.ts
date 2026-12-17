import { z } from 'zod';
import { isoDateParts, isoDateYear, type IsoDate } from '../shared/dates';
import { toHundredths } from '../shared/money';
import { IsoDateSchema, UuidSchema } from '../shared/schemas';
import { invoiceDisplayStatus, offerDisplayStatus } from '../documents/status';
import type { Document, DocumentLine } from '../documents/document';
import type { Payment } from '../documents/payment';
import type { Client } from '../entities/client';
import type { CatalogItem } from '../entities/catalog-item';
import {
	ExpenseCategorySchema,
	isRecurringTemplate,
	type Expense,
	type ExpenseCategory
} from '../expenses/expense';
import type { Project, TimeEntry } from '../time/project';
import { revenueEntries } from './revenue';

/**
 * The period is both bounds or neither (the whole history). The other three filter one
 * section each, as in the old app: the key figures only follow the period.
 */
export const AnalyticsQuerySchema = z
	.object({
		from: IsoDateSchema.optional(),
		to: IsoDateSchema.optional(),
		clientId: UuidSchema.optional(),
		category: ExpenseCategorySchema.optional(),
		projectId: UuidSchema.optional()
	})
	.refine((q) => (q.from === undefined) === (q.to === undefined), {
		message: 'A period needs both from and to'
	})
	.refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
		message: 'from must not be after to'
	});
export type AnalyticsQuery = z.infer<typeof AnalyticsQuerySchema>;

const NamedValueSchema = z.object({ name: z.string(), value: z.number() });
const RowValueSchema = NamedValueSchema.extend({ id: z.string() });
const StatusCountSchema = z.object({ status: z.string(), count: z.number().int() });
const OptionSchema = z.object({ id: z.string(), name: z.string() });

/** Amounts in Rappen, durations in minutes, `usage` in the lines' own quantities. */
export const AnalyticsReportSchema = z.object({
	unit: z.enum(['month', 'year']),
	/** 'YYYY-MM' or 'YYYY'; the arrays below run parallel to it. */
	buckets: z.array(z.string()),
	years: z.array(z.number().int()),
	options: z.object({ clients: z.array(OptionSchema), projects: z.array(OptionSchema) }),
	kpis: z.object({
		revenue: z.number().int(),
		paidInvoices: z.number().int(),
		hasCreditNotes: z.boolean(),
		outstanding: z.number().int(),
		openInvoices: z.number().int(),
		expenses: z.number().int(),
		minutes: z.number().int(),
		billableMinutes: z.number().int(),
		activeProjects: z.number().int(),
		offers: z.number().int(),
		offersAccepted: z.number().int(),
		offersDeclined: z.number().int()
	}),
	revenue: z.object({
		byBucket: z.array(z.number().int()),
		byClient: z.array(RowValueSchema),
		byItem: z.array(NamedValueSchema),
		invoiceStatus: z.array(StatusCountSchema),
		invoiced: z.array(z.number().int()),
		paid: z.array(z.number().int())
	}),
	expenses: z.object({
		byBucket: z.array(z.number().int()),
		byCategory: z.array(z.object({ category: ExpenseCategorySchema, value: z.number().int() })),
		topVendors: z.array(NamedValueSchema)
	}),
	time: z.object({
		byBucket: z.array(z.number().int()),
		byProject: z.array(RowValueSchema)
	}),
	clients: z.object({
		companies: z.number().int(),
		individuals: z.number().int(),
		/** By revenue, whatever client the revenue section is filtered to. */
		byRevenue: z.array(RowValueSchema)
	}),
	pipeline: z.object({
		funnel: z.object({
			created: z.number().int(),
			sent: z.number().int(),
			accepted: z.number().int()
		}),
		offerStatus: z.array(StatusCountSchema)
	}),
	items: z.object({
		revenue: z.array(NamedValueSchema),
		usage: z.array(NamedValueSchema),
		product: z.number().int(),
		service: z.number().int()
	})
});
export type AnalyticsReport = z.infer<typeof AnalyticsReportSchema>;

export interface AnalyticsInput {
	query: AnalyticsQuery;
	today: IsoDate;
	/** Archived Vorgänge included: their revenue counts (Entscheidung 22). */
	pipelines: readonly {
		pipeline: { clientId: string; archivedAt: string | null };
		documents: readonly Document[];
	}[];
	payments: readonly Payment[];
	/** Lines of the documents that count as revenue in the period. */
	linesByDocument: ReadonlyMap<string, readonly DocumentLine[]>;
	/** Trashed ones included, their revenue stays readable. */
	clients: readonly Pick<Client, 'id' | 'name' | 'type' | 'deletedAt'>[];
	projects: readonly Pick<Project, 'id' | 'name' | 'isActive'>[];
	catalogItems: readonly Pick<CatalogItem, 'id' | 'type'>[];
	expenses: readonly Expense[];
	/** Entries of the period. */
	timeEntries: readonly Pick<TimeEntry, 'projectId' | 'durationMinutes' | 'date' | 'isBillable'>[];
}

const INVOICE_STATUS_ORDER = ['draft', 'sent', 'overdue', 'partially_paid', 'paid', 'cancelled'];
const OFFER_STATUS_ORDER = ['draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled'];
const MAX_MONTH_BUCKETS = 24;
const TOP_VENDORS = 10;
const TOP_USED_ITEMS = 10;

interface Buckets {
	unit: 'month' | 'year';
	keys: string[];
	slot: (date: IsoDate) => number;
}

function yearKeys(first: number, last: number): string[] {
	return Array.from({ length: last - first + 1 }, (_, i) => String(first + i));
}

function bucketsFor(query: AnalyticsQuery, dates: readonly IsoDate[], today: IsoDate): Buckets {
	const byYear = (keys: string[]): Buckets => ({
		unit: 'year',
		keys,
		slot: (date) => keys.indexOf(date.slice(0, 4))
	});
	if (query.from === undefined || query.to === undefined) {
		const years = [today, ...dates].map(isoDateYear);
		return byYear(yearKeys(Math.min(...years), Math.max(...years)));
	}
	const from = isoDateParts(query.from);
	const to = isoDateParts(query.to);
	const months = (to.year - from.year) * 12 + to.month - from.month + 1;
	if (months > MAX_MONTH_BUCKETS) return byYear(yearKeys(from.year, to.year));
	const keys = Array.from({ length: months }, (_, i) => {
		const zeroBased = from.month - 1 + i;
		const year = from.year + Math.floor(zeroBased / 12);
		return `${year}-${String((zeroBased % 12) + 1).padStart(2, '0')}`;
	});
	return { unit: 'month', keys, slot: (date) => keys.indexOf(date.slice(0, 7)) };
}

function descending<T extends { value: number }>(rows: T[]): T[] {
	return rows.sort((a, b) => b.value - a.value);
}

function statusCounts(statuses: readonly string[], order: readonly string[]) {
	return order
		.map((status) => ({ status, count: statuses.filter((s) => s === status).length }))
		.filter((row) => row.count > 0);
}

function named(sums: ReadonlyMap<string, number>) {
	return descending([...sums].map(([name, value]) => ({ name, value })));
}

function add(sums: Map<string, number>, key: string, value: number): void {
	sums.set(key, (sums.get(key) ?? 0) + value);
}

/**
 * Everything the analytics page shows, computed on one read of the organisation's data.
 * Revenue follows Entscheidung 22; invoiced is by issue date, like the agreed basis of
 * Entscheidung 33, and net of credit notes.
 */
export function buildAnalytics(input: AnalyticsInput): AnalyticsReport {
	const { query, today, pipelines, payments, linesByDocument, catalogItems } = input;
	const inPeriod = (date: IsoDate) =>
		query.from === undefined || query.to === undefined || (date >= query.from && date <= query.to);
	const forClient = (clientId: string) =>
		query.clientId === undefined || clientId === query.clientId;

	const documents = pipelines.flatMap(({ pipeline, documents: docs }) =>
		docs.map((doc) => ({
			doc,
			clientId: pipeline.clientId,
			archived: pipeline.archivedAt !== null
		}))
	);
	const invoiceClient = new Map(
		documents
			.filter(({ doc }) => doc.type === 'invoice')
			.map((d) => [d.doc.id as string, d.clientId])
	);
	const livePayments = payments.filter((p) => invoiceClient.has(p.documentId));
	const allRevenue = revenueEntries(pipelines, payments);
	const revenue = allRevenue.filter((e) => inPeriod(e.date));
	const expenses = input.expenses.filter((e) => !isRecurringTemplate(e) && inPeriod(e.date));
	const shownExpenses = expenses.filter(
		(e) => query.category === undefined || e.category === query.category
	);
	const shownEntries = input.timeEntries.filter(
		(e) => query.projectId === undefined || e.projectId === query.projectId
	);

	const buckets = bucketsFor(
		query,
		[
			...revenue.map((e) => e.date),
			...expenses.map((e) => e.date),
			...input.timeEntries.map((e) => e.date),
			...livePayments.filter((p) => inPeriod(p.paidOn)).map((p) => p.paidOn),
			...documents.filter(({ doc }) => inPeriod(doc.issueDate)).map(({ doc }) => doc.issueDate)
		],
		today
	);
	const series = <T>(rows: readonly T[], date: (r: T) => IsoDate, value: (r: T) => number) => {
		const sums = buckets.keys.map(() => 0);
		for (const row of rows) {
			const slot = buckets.slot(date(row));
			if (slot >= 0) sums[slot] = (sums[slot] ?? 0) + value(row);
		}
		return sums;
	};

	// Revenue section: period and client filter.
	const shownRevenue = revenue.filter((e) => forClient(e.clientId));
	const clientName = new Map(input.clients.map((c) => [c.id as string, c.name]));
	const byClient = new Map<string, number>();
	for (const entry of shownRevenue) add(byClient, entry.clientId, entry.amount);
	const clientRows = (sums: ReadonlyMap<string, number>) =>
		descending(
			[...sums]
				.filter(([, value]) => value > 0)
				.map(([id, value]) => ({ id, name: clientName.get(id) ?? 'Kunde', value }))
		);
	const allClients = new Map<string, number>();
	for (const entry of revenue) add(allClients, entry.clientId, entry.amount);

	const lineSign = (kind: string) => (kind === 'credit_note' ? -1 : 1);
	const lineSums = (entries: typeof revenue) => {
		const totals = new Map<string, number>();
		for (const entry of entries)
			for (const line of linesByDocument.get(entry.documentId) ?? [])
				add(totals, line.name, lineSign(entry.kind) * line.lineTotal);
		return totals;
	};

	const invoices = documents.filter(
		(d): d is typeof d & { doc: Extract<Document, { type: 'invoice' }> } => d.doc.type === 'invoice'
	);
	const invoicedNet = documents.filter(({ doc, clientId }) => {
		if (!forClient(clientId) || !inPeriod(doc.issueDate) || doc.finalizedAt === null) return false;
		return doc.status !== 'cancelled' && (doc.type === 'invoice' || doc.type === 'credit_note');
	});

	// Open invoices are a state of today, not of the period, and match the dashboard.
	const open = invoices.filter(
		({ doc, archived }) => !archived && (doc.status === 'sent' || doc.status === 'partially_paid')
	);
	const paidByInvoice = new Map<string, number>();
	for (const p of livePayments) add(paidByInvoice, p.documentId, p.amount);

	const offers = documents
		.filter(
			(d): d is typeof d & { doc: Extract<Document, { type: 'offer' }> } =>
				d.doc.type === 'offer' && inPeriod(d.doc.issueDate)
		)
		.map(({ doc }) => ({
			finalized: doc.finalizedAt !== null,
			status: offerDisplayStatus(doc.status, doc.validUntil, today) as string
		}));
	const sentOffers = offers.filter((o) => o.finalized);

	// Item figures: the whole period, regardless of the client filter.
	const itemType = new Map(catalogItems.map((i) => [i.id as string, i.type]));
	const usage = new Map<string, number>();
	let product = 0;
	let service = 0;
	for (const entry of revenue) {
		const sign = lineSign(entry.kind);
		for (const line of linesByDocument.get(entry.documentId) ?? []) {
			add(usage, line.name, sign * toHundredths(line.quantity));
			const type = line.catalogItemId === null ? undefined : itemType.get(line.catalogItemId);
			if (type === 'product') product += sign * line.lineTotal;
			else if (type === 'service') service += sign * line.lineTotal;
		}
	}

	const vendors = new Map<string, number>();
	const categories = new Map<ExpenseCategory, number>();
	for (const expense of shownExpenses) {
		add(vendors, expense.vendor, expense.amount);
		categories.set(expense.category, (categories.get(expense.category) ?? 0) + expense.amount);
	}
	const projectName = new Map(input.projects.map((p) => [p.id as string, p.name]));
	const byProject = new Map<string, number>();
	for (const entry of shownEntries) add(byProject, entry.projectId, entry.durationMinutes);

	const currentYear = isoDateYear(today);
	const years = [
		...new Set([
			currentYear - 2,
			currentYear - 1,
			currentYear,
			...documents
				.filter(({ doc }) => doc.finalizedAt !== null)
				.map(({ doc }) => isoDateYear(doc.issueDate)),
			...allRevenue.map((e) => isoDateYear(e.date))
		])
	].sort((a, b) => a - b);

	const liveClients = input.clients.filter((c) => c.deletedAt === null);
	const byName = <T extends { name: string }>(rows: T[]) =>
		rows.sort((a, b) => a.name.localeCompare(b.name, 'de-CH'));

	return {
		unit: buckets.unit,
		buckets: buckets.keys,
		years,
		options: {
			clients: byName(liveClients.map((c) => ({ id: c.id as string, name: c.name }))),
			projects: byName(input.projects.map((p) => ({ id: p.id as string, name: p.name })))
		},
		kpis: {
			revenue: revenue.reduce((sum, e) => sum + e.amount, 0),
			paidInvoices: revenue.filter((e) => e.kind === 'invoice').length,
			hasCreditNotes: revenue.some((e) => e.kind === 'credit_note'),
			outstanding: open.reduce(
				(sum, { doc }) => sum + doc.total - (paidByInvoice.get(doc.id) ?? 0),
				0
			),
			openInvoices: open.length,
			expenses: expenses.reduce((sum, e) => sum + e.amount, 0),
			minutes: input.timeEntries.reduce((sum, e) => sum + e.durationMinutes, 0),
			billableMinutes: input.timeEntries
				.filter((e) => e.isBillable)
				.reduce((sum, e) => sum + e.durationMinutes, 0),
			activeProjects: input.projects.filter((p) => p.isActive).length,
			offers: sentOffers.length,
			offersAccepted: sentOffers.filter((o) => o.status === 'accepted').length,
			offersDeclined: sentOffers.filter((o) => o.status === 'rejected' || o.status === 'expired')
				.length
		},
		revenue: {
			byBucket: series(
				shownRevenue,
				(e) => e.date,
				(e) => e.amount
			),
			byClient: clientRows(byClient),
			byItem: named(lineSums(shownRevenue)).filter((row) => row.value > 0),
			invoiceStatus: statusCounts(
				invoices
					.filter(({ doc, clientId }) => forClient(clientId) && inPeriod(doc.issueDate))
					.map(({ doc }) => invoiceDisplayStatus(doc.status, doc.dueDate, today)),
				INVOICE_STATUS_ORDER
			),
			invoiced: series(
				invoicedNet,
				({ doc }) => doc.issueDate,
				({ doc }) => (doc.type === 'credit_note' ? -doc.total : doc.total)
			),
			paid: series(
				livePayments.filter(
					(p) => inPeriod(p.paidOn) && forClient(invoiceClient.get(p.documentId) ?? '')
				),
				(p) => p.paidOn,
				(p) => p.amount
			)
		},
		expenses: {
			byBucket: series(
				shownExpenses,
				(e) => e.date,
				(e) => e.amount
			),
			byCategory: descending([...categories].map(([category, value]) => ({ category, value }))),
			topVendors: named(vendors).slice(0, TOP_VENDORS)
		},
		time: {
			byBucket: series(
				shownEntries,
				(e) => e.date,
				(e) => e.durationMinutes
			),
			byProject: descending(
				[...byProject].map(([id, value]) => ({
					id,
					name: projectName.get(id) ?? 'Projekt',
					value
				}))
			)
		},
		clients: {
			companies: liveClients.filter((c) => c.type === 'company').length,
			individuals: liveClients.filter((c) => c.type === 'individual').length,
			byRevenue: clientRows(allClients)
		},
		pipeline: {
			funnel: {
				created: offers.length,
				sent: sentOffers.length,
				accepted: offers.filter((o) => o.status === 'accepted').length
			},
			offerStatus: statusCounts(
				offers.map((o) => o.status),
				OFFER_STATUS_ORDER
			)
		},
		items: {
			revenue: named(lineSums(revenue)).filter((row) => row.value > 0),
			usage: named(usage)
				.filter((row) => row.value > 0)
				.slice(0, TOP_USED_ITEMS)
				.map((row) => ({ name: row.name, value: row.value / 100 })),
			product,
			service
		}
	};
}
