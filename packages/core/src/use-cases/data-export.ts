import { z } from 'zod';
import { isoDate, type IsoDate } from '../shared/dates';
import { domainError, err, ok, type Result } from '../shared/result';
import { IsoDateSchema, UuidSchema } from '../shared/schemas';
import { DOCUMENT_TYPES, type DocumentType } from '../entities/base';
import type { Client, ContactPerson } from '../entities/client';
import type { CatalogItem } from '../entities/catalog-item';
import type { NumberSequence } from '../entities/numbering';
import type { Member, Organisation } from '../entities/organisation';
import type { Document, DocumentLine, Pipeline } from '../documents/document';
import type { Payment } from '../documents/payment';
import type { Reminder } from '../documents/reminder';
import type { Project, Task, TimeEntry } from '../time/project';
import type { Expense } from '../expenses/expense';
import type { Activity, FollowUp } from '../crosscutting/crm';
import type { TextTemplate } from '../crosscutting/text-template';
import type { Scope, UseCaseContext } from '../ports';
import { buildTimeFile, type TimeFile } from '../import/time-json';

/**
 * Documents per response. The host refuses bodies above 4.5 MB. Intro, notes and terms
 * hold up to 50 000 characters each and escaping can double them: 300 KB per document,
 * which leaves about 1.5 MB for the lines of a page of ten.
 */
export const EXPORT_PAGE_SIZE = 10;

/** Wider than any data the app can hold; the repositories list by an inclusive range. */
const ALL_FROM = isoDate('2000-01-01');
const ALL_TO = isoDate('2100-12-31');

export const ExportDocumentsInputSchema = z.object({
	page: z.number().int().min(0),
	from: IsoDateSchema.optional(),
	to: IsoDateSchema.optional(),
	types: z.array(z.enum(DOCUMENT_TYPES)).optional()
});
export type ExportDocumentsInput = z.infer<typeof ExportDocumentsInputSchema>;

export interface ExportedDocument {
	document: Document;
	pipelineTitle: string;
	clientName: string;
	lines: DocumentLine[];
	payments: Payment[];
	reminders: Reminder[];
}

export interface ExportDocumentsResult {
	total: number;
	nextPage: number | null;
	/** The Vorgänge the documents of this page belong to. */
	pipelines: Pipeline[];
	documents: ExportedDocument[];
}

const inRange = (date: IsoDate, from?: IsoDate, to?: IsoDate) =>
	(!from || date >= from) && (!to || date <= to);

/**
 * One page of the documents, with everything that hangs on them. Oldest first and by id,
 * so a page stays the same page while new documents are written. Reads only.
 */
export async function exportDocuments(
	ctx: UseCaseContext,
	scope: Scope,
	input: ExportDocumentsInput
): Promise<Result<ExportDocumentsResult>> {
	const [pipelines, documents, clients] = await Promise.all([
		ctx.repos.pipelines.list(scope, { includeArchived: true }),
		ctx.repos.documents.list(scope),
		ctx.repos.clients.list(scope, { includeDeleted: true })
	]);
	const pipelineById = new Map(pipelines.map((p) => [p.id as string, p]));
	const clientById = new Map(clients.map((c) => [c.id as string, c]));
	const types: ReadonlySet<DocumentType> | null = input.types ? new Set(input.types) : null;

	const selected = documents
		.filter(
			(d) =>
				pipelineById.has(d.pipelineId) &&
				(!types || types.has(d.type)) &&
				inRange(d.issueDate, input.from, input.to)
		)
		.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));

	const start = input.page * EXPORT_PAGE_SIZE;
	const page = selected.slice(start, start + EXPORT_PAGE_SIZE);
	const documentIds = page.map((d) => d.id);
	const invoiceIds = page.filter((d) => d.type === 'invoice').map((d) => d.id);
	const [lines, payments, reminders] = await Promise.all([
		ctx.repos.documentLines.listByDocuments(scope, documentIds),
		ctx.repos.payments.listByDocuments(scope, invoiceIds),
		ctx.repos.reminders.listByDocuments(scope, invoiceIds)
	]);

	const usedPipelines = new Map<string, Pipeline>();
	const exported = page.map((document): ExportedDocument => {
		const pipeline = pipelineById.get(document.pipelineId)!;
		usedPipelines.set(pipeline.id, pipeline);
		return {
			document,
			pipelineTitle: pipeline.title,
			clientName: document.clientSnapshot?.name ?? clientById.get(pipeline.clientId)?.name ?? '',
			lines: lines.filter((l) => l.documentId === document.id),
			payments: payments.filter((p) => p.documentId === document.id && p.deletedAt === null),
			reminders: reminders.filter((r) => r.documentId === document.id)
		};
	});

	return ok({
		total: selected.length,
		nextPage: start + EXPORT_PAGE_SIZE < selected.length ? input.page + 1 : null,
		pipelines: [...usedPipelines.values()],
		documents: exported
	});
}

export const EXPORT_SECTIONS = ['master', 'time', 'expenses'] as const;
export type ExportSection = (typeof EXPORT_SECTIONS)[number];

export interface ExportMasterSection {
	section: 'master';
	organisation: Organisation;
	members: Member[];
	numberSequences: NumberSequence[];
	textTemplates: TextTemplate[];
	clients: Client[];
	contactPersons: ContactPerson[];
	catalogItems: CatalogItem[];
	/** Every live Vorgang: the document pages only name those with a document on them. */
	pipelines: Pipeline[];
	activities: Activity[];
	followUps: FollowUp[];
}

export interface ExportTimeSection {
	section: 'time';
	projects: Project[];
	tasks: Task[];
	timeEntries: TimeEntry[];
}

export interface ExportExpensesSection {
	section: 'expenses';
	expenses: Expense[];
}

export type ExportedSection = ExportMasterSection | ExportTimeSection | ExportExpensesSection;

/**
 * One part of the complete data export; the browser joins the parts into one file.
 * Together with the document pages this is everything except the trash and the stored
 * PDFs and receipts. Reads only.
 */
export async function exportSection(
	ctx: UseCaseContext,
	scope: Scope,
	section: ExportSection
): Promise<Result<ExportedSection>> {
	const { repos } = ctx;
	if (section === 'time') {
		const [projects, tasks, timeEntries] = await Promise.all([
			repos.projects.list(scope),
			repos.tasks.list(scope),
			repos.timeEntries.listBetween(scope, ALL_FROM, ALL_TO)
		]);
		return ok({ section, projects, tasks, timeEntries });
	}
	if (section === 'expenses') {
		return ok({ section, expenses: await repos.expenses.list(scope) });
	}

	const organisation = await repos.organisations.findById(scope.organisationId);
	if (!organisation) return err(domainError('not_found', 'Organisation not found'));
	const [
		members,
		sequences,
		textTemplates,
		clients,
		contactPersons,
		catalogItems,
		pipelines,
		activities,
		followUps
	] = await Promise.all([
		repos.members.listByOrganisation(scope),
		Promise.all(DOCUMENT_TYPES.map((type) => repos.numberSequences.findByType(scope, type))),
		repos.textTemplates.list(scope),
		repos.clients.list(scope),
		repos.contactPersons.list(scope),
		repos.catalogItems.list(scope, { includeInactive: true }),
		repos.pipelines.list(scope, { includeArchived: true }),
		repos.activities.list(scope),
		repos.followUps.list(scope)
	]);
	return ok({
		section,
		organisation,
		members,
		numberSequences: sequences.filter((s): s is NumberSequence => s !== null),
		textTemplates,
		clients,
		contactPersons,
		catalogItems,
		pipelines,
		activities,
		followUps
	});
}

export const ExportTimeFileInputSchema = z.object({
	from: IsoDateSchema.optional(),
	to: IsoDateSchema.optional(),
	projectId: UuidSchema.optional(),
	billableOnly: z.boolean().optional()
});
export type ExportTimeFileInput = z.infer<typeof ExportTimeFileInputSchema>;

/** The time entries as a file the time import reads again. Reads only. */
export async function exportTimeFile(
	ctx: UseCaseContext,
	scope: Scope,
	input: ExportTimeFileInput
): Promise<Result<TimeFile>> {
	const [projects, tasks, entries] = await Promise.all([
		ctx.repos.projects.list(scope),
		ctx.repos.tasks.list(scope),
		ctx.repos.timeEntries.listBetween(scope, input.from ?? ALL_FROM, input.to ?? ALL_TO)
	]);
	const selected = entries.filter(
		(e) =>
			(!input.projectId || e.projectId === input.projectId) && (!input.billableOnly || e.isBillable)
	);
	return ok(buildTimeFile(projects, tasks, selected));
}
