import type { IsoDate, IsoDateTime } from '../shared/dates';
import type { Result } from '../shared/result';
import type { Uuid } from '../shared/ids';
import type { DocumentType } from '../entities/base';
import type { Client, ContactPerson } from '../entities/client';
import type { CatalogItem } from '../entities/catalog-item';
import type { NumberSequence } from '../entities/numbering';
import type { Member, Organisation } from '../entities/organisation';
import type { Document, DocumentLine, Pipeline } from '../documents/document';
import type { Payment } from '../documents/payment';
import type { Reminder } from '../documents/reminder';
import type { Project, Task, TimeEntry, Timer } from '../time/project';
import type { Expense } from '../expenses/expense';
import type { Activity, FollowUp } from '../crosscutting/crm';
import type { TextTemplate, TextTemplateKind } from '../crosscutting/text-template';
import type { Language } from '../shared/schemas';
import type { FileStorage } from './files';
import type { Mailer } from './mail';
import type { EmailLog } from '../crosscutting/files';

/**
 * Ports are the interfaces the core needs from the outside world. Adapters
 * implement them (adapter-supabase, adapter-resend, in-memory doubles for tests).
 * Every repository call carries the Scope so no query can forget organisation_id.
 */
export interface Scope {
	organisationId: Uuid;
	/** The acting member; written into created_by and activities. */
	memberId: Uuid;
}

export interface Clock {
	now(): Date;
	/** Calendar day in Switzerland. */
	today(): IsoDate;
}

export interface IdGenerator {
	next(): Uuid;
}

export interface Repository<T extends { id: Uuid }> {
	findById(scope: Scope, id: Uuid): Promise<T | null>;
	insert(scope: Scope, entity: T): Promise<void>;
	/** Full replace of one row; adapters may use updatedAt for optimistic locking. */
	update(scope: Scope, entity: T): Promise<void>;
}

export interface OrganisationRepository {
	findById(id: Uuid): Promise<Organisation | null>;
	update(organisation: Organisation): Promise<void>;
}

export interface MemberRepository {
	findById(scope: Scope, id: Uuid): Promise<Member | null>;
	listByOrganisation(scope: Scope): Promise<Member[]>;
	update(scope: Scope, member: Member): Promise<void>;
}

export interface ClientRepository extends Repository<Client> {
	list(scope: Scope, options?: { includeDeleted?: boolean }): Promise<Client[]>;
	listDeleted(scope: Scope): Promise<Client[]>;
}

export interface ContactPersonRepository extends Repository<ContactPerson> {
	listByClient(scope: Scope, clientId: Uuid): Promise<ContactPerson[]>;
	/** All contacts of the organisation in one query. */
	list(scope: Scope): Promise<ContactPerson[]>;
	delete(scope: Scope, id: Uuid): Promise<void>;
}

export interface CatalogItemRepository extends Repository<CatalogItem> {
	list(scope: Scope, options?: { includeInactive?: boolean }): Promise<CatalogItem[]>;
	/** Trashed items (deleted_at set), newest first. */
	listDeleted(scope: Scope): Promise<CatalogItem[]>;
}

export interface PipelineRepository extends Repository<Pipeline> {
	listByClient(scope: Scope, clientId: Uuid): Promise<Pipeline[]>;
	/** Live pipelines, newest first; archived ones only on request. */
	list(scope: Scope, options?: { includeArchived?: boolean }): Promise<Pipeline[]>;
	listDeleted(scope: Scope): Promise<Pipeline[]>;
}

export interface DocumentRepository extends Repository<Document> {
	listByPipeline(scope: Scope, pipelineId: Uuid): Promise<Document[]>;
	/** Live documents of the organisation, optionally one type, newest first. */
	list(scope: Scope, options?: { type?: DocumentType }): Promise<Document[]>;
	/** Sent offers whose validity may have lapsed; used by the expiry sweep. */
	listSentOffersValidBefore(scope: Scope, date: IsoDate): Promise<Document[]>;
	/** Trashed drafts, newest first. */
	listDeleted(scope: Scope): Promise<Document[]>;
}

export interface DocumentLineRepository {
	listByDocument(scope: Scope, documentId: Uuid): Promise<DocumentLine[]>;
	/** Lines of several documents in one query, in position order within each document. */
	listByDocuments(scope: Scope, documentIds: readonly Uuid[]): Promise<DocumentLine[]>;
	/** Drafts only; the adapter rejects writes to finalized documents (DB trigger). */
	replaceForDocument(scope: Scope, documentId: Uuid, lines: DocumentLine[]): Promise<void>;
	/** Invariante 12: provenance of finalized documents keeps catalog items and projects alive. */
	isUsedOnFinalizedDocument(
		scope: Scope,
		ref: { catalogItemId?: Uuid; projectId?: Uuid }
	): Promise<boolean>;
}

export interface PaymentRepository extends Repository<Payment> {
	listByDocument(scope: Scope, documentId: Uuid): Promise<Payment[]>;
	/** Payments of several documents in one query. */
	listByDocuments(scope: Scope, documentIds: readonly Uuid[]): Promise<Payment[]>;
	/** Live payments of the organisation, for overviews. */
	list(scope: Scope): Promise<Payment[]>;
}

export interface ReminderRepository extends Repository<Reminder> {
	listByDocument(scope: Scope, documentId: Uuid): Promise<Reminder[]>;
	listByDocuments(scope: Scope, documentIds: readonly Uuid[]): Promise<Reminder[]>;
}

export interface AllocatedNumber {
	number: string;
	/** The counter value that produced the number; feeds the QRR reference. */
	value: number;
}

export interface NumberSequenceRepository {
	findByType(scope: Scope, type: DocumentType): Promise<NumberSequence | null>;
	/**
	 * Atomically takes the next number (row lock in the adapter). Called right before
	 * the finalize write; a crash between the two leaves a gap but never a duplicate.
	 */
	allocate(scope: Scope, type: DocumentType, issueYear: number): Promise<Result<AllocatedNumber>>;
	/** Prefix, pattern and yearly flag; the counter is never written here. */
	save(scope: Scope, sequence: NumberSequence): Promise<void>;
}

export interface ProjectRepository extends Repository<Project> {
	list(scope: Scope): Promise<Project[]>;
	listDeleted(scope: Scope): Promise<Project[]>;
}

export interface TaskRepository extends Repository<Task> {
	/** Live tasks of the organisation. */
	list(scope: Scope): Promise<Task[]>;
	listDeleted(scope: Scope): Promise<Task[]>;
	listByProject(
		scope: Scope,
		projectId: Uuid,
		options?: { includeDeleted?: boolean }
	): Promise<Task[]>;
}

export interface TimeEntryRepository extends Repository<TimeEntry> {
	listByIds(scope: Scope, ids: readonly Uuid[]): Promise<TimeEntry[]>;
	listByDocumentLines(scope: Scope, documentLineIds: readonly Uuid[]): Promise<TimeEntry[]>;
	listByProject(
		scope: Scope,
		projectId: Uuid,
		options?: { includeDeleted?: boolean }
	): Promise<TimeEntry[]>;
	listByTask(scope: Scope, taskId: Uuid): Promise<TimeEntry[]>;
	/** Live entries of several projects in one query. */
	listByProjects(scope: Scope, projectIds: readonly Uuid[]): Promise<TimeEntry[]>;
	/** Live entries in a date range (inclusive), newest first. */
	listBetween(scope: Scope, from: IsoDate, to: IsoDate): Promise<TimeEntry[]>;
	listDeleted(scope: Scope): Promise<TimeEntry[]>;
}

export interface TimerRepository {
	findByMember(scope: Scope, memberId: Uuid): Promise<Timer | null>;
	insert(scope: Scope, timer: Timer): Promise<void>;
	update(scope: Scope, timer: Timer): Promise<void>;
	delete(scope: Scope, id: Uuid): Promise<void>;
}

export interface ExpenseRepository extends Repository<Expense> {
	/** Live expenses, newest first; optional inclusive date range. */
	list(
		scope: Scope,
		options?: { from?: IsoDate | undefined; to?: IsoDate | undefined }
	): Promise<Expense[]>;
	listChildren(scope: Scope, parentExpenseId: Uuid): Promise<Expense[]>;
	/** Template and date of every generated copy of the organisation, deleted ones included. */
	listOccurrenceDates(scope: Scope): Promise<{ parentExpenseId: Uuid; date: IsoDate }[]>;
	listRecurringTemplates(scope: Scope): Promise<Expense[]>;
	listDeleted(scope: Scope): Promise<Expense[]>;
	/**
	 * Inserts a generated copy unless one for the same template and date exists
	 * (unique index); returns false when it was skipped. Keeps the sweep idempotent
	 * under concurrent requests.
	 */
	insertOccurrence(scope: Scope, copy: Expense): Promise<boolean>;
}

export interface ActivityRepository {
	insert(scope: Scope, activity: Activity): Promise<void>;
	listByClient(scope: Scope, clientId: Uuid): Promise<Activity[]>;
	/** All activities of the organisation in one query. */
	list(scope: Scope): Promise<Activity[]>;
}

export interface FollowUpRepository extends Repository<FollowUp> {
	listByClient(scope: Scope, clientId: Uuid): Promise<FollowUp[]>;
	/** All follow-ups of the organisation in one query. */
	list(scope: Scope): Promise<FollowUp[]>;
	/** Pending follow-ups of the organisation, earliest due first. */
	listPending(scope: Scope): Promise<FollowUp[]>;
}

export interface EmailLogRepository {
	insert(scope: Scope, entry: EmailLog): Promise<void>;
	listByDocument(scope: Scope, documentId: Uuid): Promise<EmailLog[]>;
	/** Mails sent by the organisation since `since` (ISO date-time), for the daily quota. */
	countSince(scope: Scope, since: IsoDateTime): Promise<number>;
}

export interface TextTemplateRepository {
	find(scope: Scope, kind: TextTemplateKind, language: Language): Promise<TextTemplate | null>;
	list(scope: Scope): Promise<TextTemplate[]>;
	save(scope: Scope, template: TextTemplate): Promise<void>;
}

/** Everything a use-case may touch. Adapters assemble one of these per request. */
export interface Repositories {
	organisations: OrganisationRepository;
	members: MemberRepository;
	clients: ClientRepository;
	contactPersons: ContactPersonRepository;
	catalogItems: CatalogItemRepository;
	pipelines: PipelineRepository;
	documents: DocumentRepository;
	documentLines: DocumentLineRepository;
	payments: PaymentRepository;
	reminders: ReminderRepository;
	numberSequences: NumberSequenceRepository;
	projects: ProjectRepository;
	tasks: TaskRepository;
	timeEntries: TimeEntryRepository;
	timers: TimerRepository;
	expenses: ExpenseRepository;
	activities: ActivityRepository;
	textTemplates: TextTemplateRepository;
	emailLog: EmailLogRepository;
	followUps: FollowUpRepository;
}

export interface UseCaseContext {
	clock: Clock;
	ids: IdGenerator;
	repos: Repositories;
	files: FileStorage;
	/** null when no mail provider is configured; sending then fails with precondition_failed. */
	mail: Mailer | null;
}
