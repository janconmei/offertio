import { describe, expect, it } from 'vitest';
import type { ApiDocument, Payment, PipelineWithDocuments } from '$lib/api/types';
import { revenueEntries } from './revenue';

const invoice = (id: string, status: string, total: number): ApiDocument =>
	({ id, type: 'invoice', status, total, issueDate: '2026-01-10' }) as unknown as ApiDocument;
const creditNote = (
	id: string,
	corrects: string,
	total: number,
	overrides: Partial<{ finalizedAt: string | null; status: string }> = {}
): ApiDocument =>
	({
		id,
		type: 'credit_note',
		status: 'issued',
		total,
		correctsDocumentId: corrects,
		finalizedAt: '2026-03-02T00:00:00Z',
		issueDate: '2026-03-02',
		...overrides
	}) as unknown as ApiDocument;
const pipeline = (clientId: string, documents: ApiDocument[]) =>
	({ pipeline: { clientId }, documents }) as unknown as PipelineWithDocuments;
const payment = (documentId: string, paidOn: string): Payment => ({
	id: paidOn,
	documentId,
	amount: 1,
	paidOn,
	method: 'bank',
	reference: null,
	note: null
});

describe('revenueEntries', () => {
	it('counts a fully paid invoice on its last payment date', () => {
		const entries = revenueEntries(
			[pipeline('a', [invoice('1', 'paid', 1000)])],
			[payment('1', '2026-02-01'), payment('1', '2026-04-15')]
		);
		expect(entries).toEqual([
			{ documentId: '1', clientId: 'a', kind: 'invoice', date: '2026-04-15', amount: 1000 }
		]);
	});

	it('falls back to the issue date when a paid invoice has no payment rows', () => {
		const [entry] = revenueEntries([pipeline('a', [invoice('1', 'paid', 1000)])], []);
		expect(entry?.date).toBe('2026-01-10');
	});

	it('ignores open and partially paid invoices', () => {
		const entries = revenueEntries(
			[pipeline('a', [invoice('1', 'sent', 500), invoice('2', 'partially_paid', 900)])],
			[payment('2', '2026-02-01')]
		);
		expect(entries).toEqual([]);
	});

	it('subtracts a credit note only when its invoice was paid', () => {
		const entries = revenueEntries(
			[
				pipeline('a', [
					invoice('1', 'paid', 1000),
					creditNote('2', '1', 200),
					invoice('3', 'sent', 500),
					creditNote('4', '3', 500)
				])
			],
			[]
		);
		expect(entries.map((e) => [e.documentId, e.amount, e.date])).toEqual([
			['1', 1000, '2026-01-10'],
			['2', -200, '2026-03-02']
		]);
	});

	it('skips credit notes that are drafts or cancelled', () => {
		const entries = revenueEntries(
			[
				pipeline('a', [
					invoice('1', 'paid', 1000),
					creditNote('2', '1', 200, { finalizedAt: null, status: 'draft' }),
					creditNote('3', '1', 300, { status: 'cancelled' })
				])
			],
			[]
		);
		expect(entries.map((e) => e.documentId)).toEqual(['1']);
	});

	it('finds a corrected invoice in another pipeline', () => {
		const entries = revenueEntries(
			[pipeline('a', [creditNote('2', '1', 200)]), pipeline('a', [invoice('1', 'paid', 1000)])],
			[]
		);
		expect(entries.reduce((sum, e) => sum + e.amount, 0)).toBe(800);
	});
});
