import type {
	ApiDocument,
	ExportDocumentsPage,
	ExportExpensesSection,
	ExportMasterSection,
	ExportTimeSection,
	ExportedDocument,
	Pipeline,
	Project,
	Task,
	TimeEntry
} from '$lib/api/types';

export const DOCUMENT_TYPE_OPTIONS = [
	{ value: 'offer', label: 'Offerten' },
	{ value: 'invoice', label: 'Rechnungen' },
	{ value: 'delivery_note', label: 'Lieferscheine' },
	{ value: 'credit_note', label: 'Gutschriften' }
] as const;

export type ExportDocumentType = (typeof DOCUMENT_TYPE_OPTIONS)[number]['value'];
export type DocumentTypeSelection = Record<ExportDocumentType, boolean>;

/** The ticked types, or null when all are ticked and no filter is needed. */
export function selectedDocumentTypes(
	selection: DocumentTypeSelection
): ExportDocumentType[] | null {
	const chosen = DOCUMENT_TYPE_OPTIONS.map((o) => o.value).filter((type) => selection[type]);
	return chosen.length === DOCUMENT_TYPE_OPTIONS.length ? null : chosen;
}

export function documentsExportPath(
	page: number,
	period: { from: string; to: string } | null,
	types: readonly ExportDocumentType[] | null
): string {
	const parts = [`page=${page}`];
	if (period) parts.push(`from=${period.from}`, `to=${period.to}`);
	if (types) parts.push(`types=${types.join(',')}`);
	return `/exports/documents?${parts.join('&')}`;
}

export interface CollectedDocuments {
	pipelines: Pipeline[];
	documents: ExportedDocument[];
}

/** Walks the pages one after the other; each is its own request to stay under the body limit. */
export async function fetchAllDocumentPages(
	get: (path: string) => Promise<ExportDocumentsPage>,
	pathFor: (page: number) => string
): Promise<CollectedDocuments> {
	const pipelines = new Map<string, Pipeline>();
	const documents: ExportedDocument[] = [];
	for (let page: number | null = 0; page !== null;) {
		const result: ExportDocumentsPage = await get(pathFor(page));
		for (const pipeline of result.pipelines) pipelines.set(pipeline.id, pipeline);
		documents.push(...result.documents);
		page = result.nextPage;
	}
	return { pipelines: [...pipelines.values()], documents };
}

const francs = (rappen: number | null) => (rappen === null ? '' : (rappen / 100).toFixed(2));

const documentColumns = (document: ApiDocument, entry: ExportedDocument) => ({
	Typ: document.type,
	Nummer: document.number,
	Status: document.status,
	Datum: document.issueDate,
	Kunde: entry.clientName,
	Vorgang: entry.pipelineTitle,
	Netto: francs(document.subtotal - document.discountAmount),
	MWST: francs(document.vatTotal),
	Total: francs(document.total)
});

/** One row per document, or one per position with the document repeated on each. */
export function documentCsvRows(
	entries: readonly ExportedDocument[],
	withLines: boolean
): Record<string, unknown>[] {
	if (!withLines) return entries.map((entry) => documentColumns(entry.document, entry));
	return entries.flatMap((entry): Record<string, unknown>[] => {
		const base = documentColumns(entry.document, entry);
		if (entry.lines.length === 0) {
			return [
				{
					...base,
					Position: '',
					Bezeichnung: '',
					Menge: '',
					Einheit: '',
					Einzelpreis: '',
					'MWST-Satz': '',
					'Betrag Position': ''
				}
			];
		}
		return entry.lines.map((line) => ({
			...base,
			Position: line.position,
			Bezeichnung: line.name,
			Menge: line.quantity,
			Einheit: line.unit,
			Einzelpreis: francs(line.unitPrice),
			'MWST-Satz': line.vatRate,
			'Betrag Position': francs(line.lineTotal)
		}));
	});
}

/** The JSON file of the documents; amounts stay in Rappen, as everywhere in the API. */
export function documentsExportFile(
	entries: readonly ExportedDocument[],
	withLines: boolean,
	exportedAt: string
) {
	return {
		exportedAt,
		documents: entries.map(
			({ document, pipelineTitle, clientName, lines, payments, reminders }) => ({
				...document,
				vorgang: pipelineTitle,
				kunde: clientName,
				...(withLines ? { lines } : {}),
				payments,
				reminders
			})
		)
	};
}

export interface TimeExportFilter {
	projectId: string | null;
	billableOnly: boolean;
}

export function timeCsvRows(
	entries: readonly TimeEntry[],
	projects: readonly Project[],
	tasks: readonly Task[],
	filter: TimeExportFilter
): Record<string, unknown>[] {
	const projectName = new Map(projects.map((p) => [p.id, p.name]));
	const taskName = new Map(tasks.map((t) => [t.id, t.name]));
	return entries
		.filter(
			(e) =>
				(filter.projectId === null || e.projectId === filter.projectId) &&
				(!filter.billableOnly || e.isBillable)
		)
		.map((e) => ({
			Datum: e.date,
			Von: e.startTime,
			Bis: e.endTime,
			Minuten: e.durationMinutes,
			Beschreibung: e.description,
			Verrechenbar: e.isBillable ? 'ja' : 'nein',
			Verrechnet: e.documentLineId ? 'ja' : 'nein',
			Projekt: projectName.get(e.projectId) ?? '',
			Aufgabe: e.taskId ? (taskName.get(e.taskId) ?? '') : ''
		}));
}

export interface FullExportParts {
	exportedAt: string;
	master: ExportMasterSection;
	time: ExportTimeSection;
	expenses: ExportExpensesSection;
	documents: CollectedDocuments;
}

/** The complete data export as one file. Money stays in Rappen, nothing is reformatted. */
export function buildFullExport(parts: FullExportParts) {
	const { section: _master, ...master } = parts.master;
	const { section: _time, ...time } = parts.time;
	return {
		exportedAt: parts.exportedAt,
		version: '2',
		moneyUnit: 'rappen',
		...master,
		...time,
		expenses: parts.expenses.expenses,
		documents: parts.documents.documents
	};
}
