import { describe, expect, it, vi } from 'vitest';
import type { DocumentLine, ExportedDocument, Project, Task, TimeEntry } from '$lib/api/types';
import {
	buildFullExport,
	documentsExportFile,
	documentsExportPath,
	documentCsvRows,
	fetchAllDocumentPages,
	selectedDocumentTypes,
	timeCsvRows
} from './export';

const line = (overrides: Partial<DocumentLine> = {}) =>
	({
		position: 1,
		name: 'Konzept',
		quantity: 2,
		unit: 'hour',
		unitPrice: 15000,
		vatRate: 8.1,
		discountPct: null,
		lineTotal: 30000,
		...overrides
	}) as DocumentLine;

const entry = (overrides: Partial<ExportedDocument> = {}): ExportedDocument =>
	({
		document: {
			id: 'd1',
			type: 'invoice',
			number: 'INV-1',
			status: 'sent',
			issueDate: '2026-02-01',
			subtotal: 30000,
			discountAmount: 0,
			vatTotal: 2430,
			total: 32430
		},
		pipelineTitle: 'Website',
		clientName: 'Beispiel AG',
		lines: [line(), line({ position: 2, name: 'Hosting', lineTotal: 5000 })],
		payments: [],
		reminders: [],
		...overrides
	}) as unknown as ExportedDocument;

describe('selectedDocumentTypes', () => {
	it('lists the ticked types and is null when all are ticked', () => {
		expect(
			selectedDocumentTypes({
				offer: true,
				invoice: false,
				delivery_note: true,
				credit_note: false
			})
		).toEqual(['offer', 'delivery_note']);
		expect(
			selectedDocumentTypes({
				offer: true,
				invoice: true,
				delivery_note: true,
				credit_note: true
			})
		).toBeNull();
	});
});

describe('documentsExportPath', () => {
	it('carries the page, period and types', () => {
		expect(
			documentsExportPath(0, { from: '2026-01-01', to: '2026-12-31' }, ['offer', 'invoice'])
		).toBe('/exports/documents?page=0&from=2026-01-01&to=2026-12-31&types=offer,invoice');
	});

	it('leaves out what is not filtered', () => {
		expect(documentsExportPath(2, null, null)).toBe('/exports/documents?page=2');
	});
});

describe('fetchAllDocumentPages', () => {
	it('follows nextPage and joins pages and pipelines without repeats', async () => {
		const get = vi.fn(async (path: string) =>
			path.includes('page=0')
				? {
						total: 3,
						nextPage: 1,
						pipelines: [{ id: 'p1' }],
						documents: [entry(), entry()]
					}
				: { total: 3, nextPage: null, pipelines: [{ id: 'p1' }], documents: [entry()] }
		);
		const result = await fetchAllDocumentPages(get as never, (page) => `/page=${page}`);
		expect(get).toHaveBeenCalledTimes(2);
		expect(result.documents).toHaveLength(3);
		expect(result.pipelines).toHaveLength(1);
	});
});

describe('documentCsvRows', () => {
	it('writes one row per document in francs without positions', () => {
		const [row, ...rest] = documentCsvRows([entry()], false);
		expect(rest).toEqual([]);
		expect(row).toMatchObject({
			Nummer: 'INV-1',
			Kunde: 'Beispiel AG',
			Vorgang: 'Website',
			Netto: '300.00',
			MWST: '24.30',
			Total: '324.30'
		});
		expect(row).not.toHaveProperty('Position');
	});

	it('writes one row per position, keeping a document without any', () => {
		const rows = documentCsvRows([entry(), entry({ lines: [] })], true);
		expect(rows).toHaveLength(3);
		expect(rows[1]).toMatchObject({
			Position: 2,
			Bezeichnung: 'Hosting',
			'Betrag Position': '50.00'
		});
		expect(rows[2]).toMatchObject({ Nummer: 'INV-1', Position: '', Bezeichnung: '' });
	});

	it('leaves the price of a delivery note empty', () => {
		const [row] = documentCsvRows([entry({ lines: [line({ unitPrice: null })] })], true);
		expect(row?.['Einzelpreis']).toBe('');
	});
});

describe('documentsExportFile', () => {
	it('keeps positions, payments and names, or drops the positions on request', () => {
		const withLines = documentsExportFile([entry()], true, '2026-11-10T10:00:00Z');
		expect(withLines.documents[0]).toMatchObject({
			kunde: 'Beispiel AG',
			vorgang: 'Website',
			lines: [{ name: 'Konzept' }, { name: 'Hosting' }]
		});
		const without = documentsExportFile([entry()], false, '2026-11-10T10:00:00Z');
		expect(without.documents[0]).not.toHaveProperty('lines');
		expect(without.documents[0]).toHaveProperty('payments');
	});
});

describe('timeCsvRows', () => {
	const projects = [
		{ id: 'p1', name: 'Website' },
		{ id: 'p2', name: 'Shop' }
	] as Project[];
	const tasks = [{ id: 't1', name: 'Konzept' }] as Task[];
	const timeEntry = (overrides: Partial<TimeEntry>) =>
		({
			date: '2026-02-01',
			startTime: '09:00',
			endTime: '10:00',
			durationMinutes: 60,
			description: null,
			isBillable: true,
			documentLineId: null,
			projectId: 'p1',
			taskId: 't1',
			...overrides
		}) as TimeEntry;
	const entries = [
		timeEntry({}),
		timeEntry({ projectId: 'p2', taskId: null }),
		timeEntry({ isBillable: false })
	];

	it('names project and task', () => {
		const rows = timeCsvRows(entries, projects, tasks, { projectId: null, billableOnly: false });
		expect(rows).toHaveLength(3);
		expect(rows[0]).toMatchObject({ Projekt: 'Website', Aufgabe: 'Konzept' });
		expect(rows[1]).toMatchObject({ Projekt: 'Shop', Aufgabe: '' });
	});

	it('filters by project and billable', () => {
		expect(
			timeCsvRows(entries, projects, tasks, { projectId: 'p2', billableOnly: false })
		).toHaveLength(1);
		expect(
			timeCsvRows(entries, projects, tasks, { projectId: null, billableOnly: true })
		).toHaveLength(2);
	});
});

describe('buildFullExport', () => {
	it('joins the parts and keeps money in Rappen', () => {
		const file = buildFullExport({
			exportedAt: '2026-11-10T10:00:00Z',
			master: {
				section: 'master',
				organisation: { id: 'o1' },
				clients: [{ id: 'c1' }],
				pipelines: [{ id: 'p1' }, { id: 'empty' }]
			} as never,
			time: { section: 'time', projects: [], tasks: [], timeEntries: [{ id: 'te1' }] } as never,
			expenses: { section: 'expenses', expenses: [{ id: 'e1', amount: 1234 }] } as never,
			documents: { pipelines: [{ id: 'p1' }], documents: [entry()] } as never
		});
		expect(file).toMatchObject({
			exportedAt: '2026-11-10T10:00:00Z',
			version: '2',
			moneyUnit: 'rappen',
			organisation: { id: 'o1' },
			clients: [{ id: 'c1' }],
			timeEntries: [{ id: 'te1' }],
			expenses: [{ id: 'e1', amount: 1234 }],
			pipelines: [{ id: 'p1' }, { id: 'empty' }]
		});
		expect(file.documents[0]?.lines).toHaveLength(2);
		expect(file).not.toHaveProperty('section');
	});
});
