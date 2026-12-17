import { describe, expect, it } from 'vitest';
import type { ApiDocument, Payment, PipelineWithDocuments } from '$lib/api/types';
import { clientKpis, inactiveClients, inactivity, relativeDate } from './kpis';

const invoice = (id: string, status: string, total: number): ApiDocument =>
	({
		id,
		type: 'invoice',
		status,
		total,
		finalizedAt: status === 'draft' ? null : '2026-01-02T00:00:00Z',
		sentAt: status === 'draft' ? null : '2026-01-02T00:00:00Z',
		createdAt: '2026-01-01T00:00:00Z',
		sourceDocumentId: null
	}) as unknown as ApiDocument;

const creditNote = (id: string, corrects: string, total: number): ApiDocument =>
	({
		id,
		type: 'credit_note',
		status: 'issued',
		total,
		correctsDocumentId: corrects,
		finalizedAt: '2026-03-01T00:00:00Z',
		sentAt: null,
		createdAt: '2026-03-01T00:00:00Z',
		sourceDocumentId: null
	}) as unknown as ApiDocument;

const pipeline = (clientId: string, documents: ApiDocument[]): PipelineWithDocuments =>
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

describe('clientKpis', () => {
	it('counts only paid invoices as revenue', () => {
		const kpis = clientKpis(
			[pipeline('a', [invoice('1', 'paid', 1000), invoice('2', 'sent', 500)])],
			[]
		);
		expect(kpis.get('a')?.revenue).toBe(1000);
		expect(kpis.get('a')?.documents).toBe(2);
	});

	it('subtracts credit notes on paid invoices only', () => {
		const kpis = clientKpis(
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
		expect(kpis.get('a')?.revenue).toBe(800);
	});

	it('uses the latest of sending and payment dates as last activity', () => {
		const kpis = clientKpis(
			[pipeline('a', [invoice('1', 'paid', 1000)])],
			[payment('1', '2026-05-05')]
		);
		expect(kpis.get('a')?.lastActivity).toBe('2026-05-05');
	});

	it('does not let a fresh draft hide a long silence', () => {
		const draft = { ...invoice('2', 'draft', 100), createdAt: '2026-11-08T00:00:00Z' };
		const kpis = clientKpis([pipeline('a', [invoice('1', 'sent', 500), draft])], []);
		expect(kpis.get('a')?.lastActivity).toBe('2026-01-02T00:00:00Z');
	});

	it('falls back to the creation date when nothing was ever sent', () => {
		const kpis = clientKpis([pipeline('a', [invoice('1', 'draft', 100)])], []);
		expect(kpis.get('a')?.lastActivity).toBe('2026-01-01T00:00:00Z');
	});

	it('knows no activity for a client without documents', () => {
		expect(clientKpis([pipeline('a', [])], []).get('a')?.lastActivity).toBeNull();
	});
});

describe('inactivity', () => {
	const now = new Date('2026-11-09T12:00:00Z');
	it('grades by months since the last contact', () => {
		expect(inactivity('2026-10-01', now)).toBe('active');
		expect(inactivity('2026-07-01', now)).toBe('warning');
		expect(inactivity('2026-01-01', now)).toBe('error');
		expect(inactivity(null, now)).toBe('error');
	});
});

describe('relativeDate', () => {
	const now = new Date('2026-11-09T12:00:00Z');
	it('reads like the old app', () => {
		expect(relativeDate(null, now)).toBe('Noch kein Kontakt');
		expect(relativeDate('2026-11-09T08:00:00Z', now)).toBe('Heute');
		expect(relativeDate('2026-07-01', now)).toBe('vor 4 Monaten');
		expect(relativeDate('2024-07-01', now)).toBe('vor 2 Jahren');
	});
});

describe('inactiveClients', () => {
	const now = new Date('2026-11-09T12:00:00Z');
	const client = (id: string, deletedAt: string | null = null) => ({ id, deletedAt });
	const kpis = new Map([
		['recent', { revenue: 0, documents: 1, lastActivity: '2026-10-20' }],
		['warm', { revenue: 0, documents: 1, lastActivity: '2026-07-01' }],
		['cold', { revenue: 0, documents: 1, lastActivity: '2025-01-01' }],
		['trashed', { revenue: 0, documents: 1, lastActivity: '2024-01-01' }]
	]);

	it('lists those without recent contact, the longest silence first, never-contacted on top', () => {
		const list = inactiveClients(
			[client('recent'), client('warm'), client('cold'), client('never')],
			kpis,
			now
		);
		expect(list.map((c) => [c.client.id, c.state])).toEqual([
			['never', 'error'],
			['cold', 'error'],
			['warm', 'warning']
		]);
		expect(list[1]?.lastActivity).toBe('2025-01-01');
	});

	it('leaves out trashed clients', () => {
		expect(inactiveClients([client('trashed', '2026-01-01')], kpis, now)).toEqual([]);
	});

	it('shows five at most, like the old widget', () => {
		const many = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => client(id));
		expect(inactiveClients(many, new Map(), now)).toHaveLength(5);
	});
});
