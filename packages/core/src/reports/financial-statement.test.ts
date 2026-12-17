import { describe, expect, it } from 'vitest';
import type { Expense } from '../expenses/expense';
import type { Client } from '../entities/client';
import type { Document, DocumentLine } from '../documents/document';
import type { Payment } from '../documents/payment';
import type { Project, TimeEntry } from '../time/project';
import { buildFinancialStatement, type StatementVatSettings } from './financial-statement';
import { revenueEntries, statementYears } from './revenue';

/** Only the fields the statement reads; ids stay readable. */
const invoice = (id: string, total: number, extra: Partial<Document> = {}) =>
	({
		id,
		pipelineId: `p-${id}`,
		type: 'invoice',
		status: 'paid',
		issueDate: '2026-01-10',
		finalizedAt: '2026-01-10T08:00:00Z',
		total,
		vatBreakdown: [],
		correctsDocumentId: undefined,
		...extra
	}) as unknown as Document;

const creditNote = (id: string, total: number, corrects: string, issueDate: string) =>
	({
		id,
		pipelineId: `p-${corrects}`,
		type: 'credit_note',
		status: 'issued',
		issueDate,
		finalizedAt: `${issueDate}T08:00:00Z`,
		total,
		vatBreakdown: [],
		correctsDocumentId: corrects
	}) as unknown as Document;

const payment = (documentId: string, paidOn: string) => ({ documentId, paidOn }) as Payment;
const pipelines = (clientId: string, ...documents: Document[]) => ({
	pipeline: { clientId },
	documents
});
const expense = (date: string, amount: number, extra: Partial<Expense> = {}) =>
	({
		date,
		amount,
		vatAmount: null,
		category: 'office',
		isRecurring: false,
		parentExpenseId: null,
		...extra
	}) as unknown as Expense;
const line = (name: string, quantity: number, lineTotal: number) =>
	({ name, quantity, lineTotal, position: 1 }) as unknown as DocumentLine;

const client = (id: string, name: string) => ({ id, name }) as Client;

const NOT_LIABLE: StatementVatSettings = {
	vatLiable: false,
	vatMethod: null,
	netTaxRates: null,
	vatAccountingBasis: null
};

function build(overrides: Partial<Parameters<typeof buildFinancialStatement>[0]> = {}) {
	return buildFinancialStatement({
		year: 2026,
		vat: NOT_LIABLE,
		revenue: [],
		documents: [],
		linesByDocument: new Map(),
		clients: [],
		expenses: [],
		projects: [],
		timeEntries: [],
		...overrides
	});
}

describe('revenueEntries (decision 22)', () => {
	it('counts fully paid invoices at their last payment and nothing else', () => {
		const entries = revenueEntries(
			[
				pipelines(
					'c1',
					invoice('a', 10000),
					invoice('open', 5000, { status: 'sent' } as never),
					invoice('part', 5000, { status: 'partially_paid' } as never)
				)
			],
			[payment('a', '2026-03-01'), payment('a', '2027-01-05'), payment('part', '2026-02-01')]
		);
		expect(entries).toEqual([
			{ documentId: 'a', clientId: 'c1', kind: 'invoice', date: '2027-01-05', amount: 10000 }
		]);
	});

	it('takes credit notes off at their issue date, only for paid invoices', () => {
		const entries = revenueEntries(
			[
				pipelines(
					'c1',
					invoice('a', 10000),
					creditNote('cn', 3000, 'a', '2026-06-01'),
					invoice('open', 5000, { status: 'sent' } as never),
					creditNote('other', 500, 'open', '2026-06-01'),
					{ ...creditNote('draft', 100, 'a', '2026-06-01'), finalizedAt: null } as Document
				)
			],
			[payment('a', '2026-02-01')]
		);
		expect(entries.map((e) => [e.documentId, e.amount, e.date])).toEqual([
			['a', 10000, '2026-02-01'],
			['cn', -3000, '2026-06-01']
		]);
	});

	it('falls back to the issue date when a paid invoice has no payment row', () => {
		const entries = revenueEntries([pipelines('c1', invoice('a', 100))], []);
		expect(entries[0]?.date).toBe('2026-01-10');
	});
});

describe('statementYears', () => {
	it('lists years with revenue or expenses, newest first, always with the current one', () => {
		const revenue = revenueEntries(
			[pipelines('c1', invoice('a', 100))],
			[payment('a', '2024-02-01')]
		);
		expect(
			statementYears(
				revenue,
				[expense('2025-05-05', 100), expense('2023-05-05', 100, { isRecurring: true })],
				2026
			)
		).toEqual([2026, 2025, 2024]);
	});
});

describe('buildFinancialStatement', () => {
	const documents = [
		invoice('a', 10000),
		invoice('b', 20000),
		creditNote('cn', 3000, 'a', '2026-06-15')
	];
	const revenue = [
		...revenueEntries(
			[
				pipelines('c1', invoice('a', 10000), creditNote('cn', 3000, 'a', '2026-06-15')),
				pipelines('c2', invoice('b', 20000))
			],
			[payment('a', '2026-03-31'), payment('b', '2026-12-31')]
		)
	];

	it('sums revenue, expenses and the result in Rappen, net of credit notes', () => {
		const statement = build({
			revenue,
			documents,
			expenses: [expense('2026-02-02', 5000), expense('2025-12-31', 999)]
		});
		expect(statement.profitLoss).toEqual({
			revenue: 27000,
			expenses: 5000,
			result: 22000
		});
		expect(statement.paidInvoiceCount).toBe(2);
		expect(statement.expenseCount).toBe(1);
	});

	it('leaves out a year it was not asked for and counts by the payment year', () => {
		const statement = build({ year: 2027, revenue, documents });
		expect(statement.profitLoss.revenue).toBe(0);
		expect(statement.monthly.every((m) => m.revenue === 0)).toBe(true);
	});

	it('leaves out recurring templates but counts their copies', () => {
		const statement = build({
			expenses: [
				expense('2026-01-01', 1000, { isRecurring: true }),
				expense('2026-02-01', 1000, { parentExpenseId: 'tpl' as never })
			]
		});
		expect(statement.expenseCount).toBe(1);
		expect(statement.profitLoss.expenses).toBe(1000);
	});

	it('books every month on its own and agrees with the year total', () => {
		const statement = build({
			revenue,
			documents,
			expenses: [expense('2026-03-02', 700), expense('2026-03-20', 300)]
		});
		expect(statement.monthly).toHaveLength(12);
		expect(statement.monthly[2]).toMatchObject({
			revenue: 10000,
			invoiceCount: 1,
			expenses: 1000
		});
		expect(statement.monthly[5]).toMatchObject({ revenue: -3000, invoiceCount: 0 });
		expect(statement.monthly[11]).toMatchObject({ revenue: 20000, invoiceCount: 1 });
		expect(statement.monthly.reduce((s, m) => s + m.revenue, 0)).toBe(statement.profitLoss.revenue);
	});

	it('breaks revenue down by client, highest first, net of credit notes', () => {
		const statement = build({
			revenue,
			documents,
			clients: [client('c1', 'Alpha AG'), client('c2', 'Beta GmbH')]
		});
		expect(statement.revenueByClient).toEqual([
			{ clientName: 'Beta GmbH', invoiceCount: 1, revenue: 20000 },
			{ clientName: 'Alpha AG', invoiceCount: 1, revenue: 7000 }
		]);
		expect(build({ revenue, documents }).revenueByClient[0]?.clientName).toBe('Unbekannter Kunde');
	});

	it('breaks revenue down by line name and takes credit note lines off', () => {
		const statement = build({
			revenue,
			documents,
			linesByDocument: new Map([
				['a', [line('Beratung', 1.5, 7500), line('Hosting', 1, 2500)]],
				['b', [line('Beratung', 0.1, 20000)]],
				['cn', [line('Hosting', 1, 2500)]]
			])
		});
		expect(statement.revenueByItem).toEqual([
			{ name: 'Beratung', quantity: 1.6, revenue: 27500 },
			{ name: 'Hosting', quantity: 0, revenue: 0 }
		]);
	});

	it('groups expenses by category with amount and VAT', () => {
		const statement = build({
			expenses: [
				expense('2026-01-01', 1000, { category: 'travel', vatAmount: 75 as never }),
				expense('2026-01-02', 500, { category: 'travel' }),
				expense('2026-01-03', 4000, { category: 'office', vatAmount: 300 as never })
			]
		});
		expect(statement.expensesByCategory).toEqual([
			{ category: 'office', expenseCount: 1, amount: 4000, vatAmount: 300 },
			{ category: 'travel', expenseCount: 2, amount: 1500, vatAmount: 75 }
		]);
	});

	describe('time', () => {
		const projects = [
			{ id: 'p1', name: 'Website', hourlyRate: 12000 },
			{ id: 'p2', name: 'Shop', hourlyRate: 10001 }
		] as unknown as Project[];
		const entry = (projectId: string, durationMinutes: number, isBillable = true) =>
			({ projectId, durationMinutes, isBillable }) as TimeEntry;

		it('sums minutes and values each project once, in whole Rappen', () => {
			const statement = build({
				projects,
				timeEntries: [entry('p1', 90), entry('p1', 30, false), entry('p2', 10), entry('p2', 10)]
			});
			// 20 min at 100.01: 3333.67 Rappen, rounded once per project.
			expect(statement.time).toEqual({
				totalMinutes: 140,
				billableMinutes: 110,
				billableValue: 18000 + 3334,
				byProject: [
					{ name: 'Website', totalMinutes: 120, billableMinutes: 90, billableValue: 18000 },
					{ name: 'Shop', totalMinutes: 20, billableMinutes: 20, billableValue: 3334 }
				]
			});
		});

		it('counts entries of a vanished project in the total only', () => {
			const statement = build({ timeEntries: [entry('gone', 15)] });
			expect(statement.time.totalMinutes).toBe(15);
			expect(statement.time.byProject).toEqual([]);
		});
	});

	describe('VAT', () => {
		const withVat = (id: string, total: number, issueDate: string, base: number, amount: number) =>
			invoice(id, total, {
				issueDate,
				vatBreakdown: [{ rate: 8.1, base, amount }]
			} as never);
		const a = withVat('a', 10810, '2026-01-10', 10000, 810);
		const open = withVat('open', 5405, '2026-05-01', 5000, 405);
		(open as { status: string }).status = 'sent';
		const cn = {
			...creditNote('cn', 1081, 'a', '2026-06-15'),
			vatBreakdown: [{ rate: 8.1, base: 1000, amount: 81 }]
		} as Document;
		const docs = [a, open, cn];
		const entries = revenueEntries([pipelines('c1', a, open, cn)], [payment('a', '2026-03-31')]);

		const effective = (basis: 'agreed' | 'received' | null): StatementVatSettings => ({
			vatLiable: true,
			vatMethod: 'effective',
			netTaxRates: null,
			vatAccountingBasis: basis
		});

		it('is absent for an organisation without VAT liability', () => {
			expect(build({ revenue: entries, documents: docs }).vat).toBeNull();
		});

		it('effective, received: paid invoices net of credit notes, by payment year', () => {
			const statement = build({
				vat: effective('received'),
				revenue: entries,
				documents: docs,
				expenses: [expense('2026-02-02', 5000, { vatAmount: 200 as never })]
			});
			expect(statement.vat).toEqual({
				method: 'effective',
				basis: 'received',
				collected: [
					{ rate: 8.1, base: 9000, amount: 729 },
					{ rate: 3.8, base: 0, amount: 0 },
					{ rate: 2.6, base: 0, amount: 0 }
				],
				totalCollected: 729,
				paidOnExpenses: 200,
				net: 529
			});
		});

		it('treats an organisation without a basis like the old app, by payment', () => {
			const statement = build({ vat: effective(null), revenue: entries, documents: docs });
			expect(statement.vat).toMatchObject({ basis: 'received', totalCollected: 729 });
		});

		it('effective, agreed: every finalized invoice at its issue date, paid or not', () => {
			const statement = build({ vat: effective('agreed'), revenue: entries, documents: docs });
			expect(statement.vat).toMatchObject({ basis: 'agreed', totalCollected: 810 + 405 - 81 });
		});

		it('agreed leaves out cancelled invoices, drafts and their credit notes', () => {
			const cancelled = { ...withVat('x', 100, '2026-01-01', 90, 10), status: 'cancelled' };
			const draft = { ...withVat('y', 100, '2026-01-01', 90, 10), finalizedAt: null };
			const orphan = {
				...creditNote('z', 100, 'x', '2026-02-01'),
				vatBreakdown: [{ rate: 8.1, base: 90, amount: 10 }]
			};
			const statement = build({
				vat: effective('agreed'),
				documents: [cancelled, draft, orphan] as Document[]
			});
			expect(statement.vat).toMatchObject({ totalCollected: 0 });
		});

		it('keeps pre-2024 rates on migrated invoices instead of dropping them', () => {
			const old = invoice('o', 1077, {
				vatBreakdown: [{ rate: 7.7, base: 1000, amount: 77 }]
			} as never);
			const statement = build({
				vat: effective('received'),
				revenue: revenueEntries([pipelines('c', old)], [payment('o', '2026-01-02')]),
				documents: [old]
			});
			expect(statement.vat).toMatchObject({ totalCollected: 77 });
			expect(
				(statement.vat as { collected: { rate: number }[] }).collected.map((c) => c.rate)
			).toEqual([8.1, 3.8, 2.6, 7.7]);
		});

		const netTax = (
			rates: number[],
			basis: 'agreed' | 'received' = 'received'
		): StatementVatSettings => ({
			vatLiable: true,
			vatMethod: 'net_tax_rate',
			netTaxRates: rates,
			vatAccountingBasis: basis
		});

		it('net tax rate: revenue times the rate, no input tax', () => {
			const statement = build({
				vat: netTax([6.2]),
				revenue: entries,
				documents: docs,
				expenses: [expense('2026-02-02', 5000, { vatAmount: 200 as never })]
			});
			// (10810 - 1081) * 6.2 % = 603.198 Rappen
			expect(statement.vat).toEqual({
				method: 'net_tax_rate',
				basis: 'received',
				revenue: 9729,
				rates: [6.2],
				tax: 603
			});
		});

		it('net tax rate, agreed: counts the issue date instead', () => {
			const statement = build({ vat: netTax([6.2], 'agreed'), revenue: entries, documents: docs });
			expect(statement.vat).toMatchObject({ basis: 'agreed', revenue: 10810 + 5405 - 1081 });
		});

		it('computes no tax when two rates are set: the model cannot split the revenue', () => {
			const statement = build({ vat: netTax([6.2, 0.6]), revenue: entries, documents: docs });
			expect(statement.vat).toMatchObject({ rates: [6.2, 0.6], tax: null, revenue: 9729 });
		});
	});
});
