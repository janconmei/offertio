import { toIsoDateTime, type IsoDate } from '../shared/dates';
import { domainError, err, ok, type Result } from '../shared/result';
import type { EmailLog } from '../crosscutting/files';
import type { MailMessage, Mailer } from '../ports/mail';
import type { Uuid } from '../shared/ids';
import type { Language } from '../shared/schemas';
import type { DocumentType } from '../entities/base';
import type { Client, ContactPerson } from '../entities/client';
import type { CatalogItem } from '../entities/catalog-item';
import { allocateNumber, type NumberSequence } from '../entities/numbering';
import type { Member, Organisation } from '../entities/organisation';
import type { Document, DocumentLine, Pipeline } from '../documents/document';
import type { Payment } from '../documents/payment';
import type { Reminder } from '../documents/reminder';
import type { Project, Task, TimeEntry, Timer } from '../time/project';
import type { Expense } from '../expenses/expense';
import type { Activity, FollowUp } from '../crosscutting/crm';
import type { FileKind, StoredFile } from '../crosscutting/files';
import type { FileStorage } from '../ports/files';
import type { TextTemplate, TextTemplateKind } from '../crosscutting/text-template';
import type {
	AllocatedNumber,
	Clock,
	IdGenerator,
	Repositories,
	Repository,
	Scope,
	UseCaseContext
} from '../ports';
import { fixedClock } from '../ports/defaults';

/**
 * In-memory implementations of every port, for use-case tests and for the API
 * package's tests. They enforce the organisation filter like the real adapter.
 */
class MemoryRepository<T extends { id: Uuid; organisationId: Uuid }> implements Repository<T> {
	readonly rows = new Map<Uuid, T>();

	async findById(scope: Scope, id: Uuid): Promise<T | null> {
		const row = this.rows.get(id);
		return row && row.organisationId === scope.organisationId ? structuredClone(row) : null;
	}

	async insert(scope: Scope, entity: T): Promise<void> {
		assertScope(scope, entity);
		if (this.rows.has(entity.id)) throw new Error(`duplicate id ${entity.id}`);
		this.rows.set(entity.id, structuredClone(entity));
	}

	async update(scope: Scope, entity: T): Promise<void> {
		assertScope(scope, entity);
		if (!this.rows.has(entity.id)) throw new Error(`unknown id ${entity.id}`);
		this.rows.set(entity.id, structuredClone(entity));
	}

	all(scope: Scope): T[] {
		return [...this.rows.values()]
			.filter((r) => r.organisationId === scope.organisationId)
			.map((r) => structuredClone(r));
	}
}

function deletedOf<T extends { deletedAt: string | null }>(rows: T[]): T[] {
	return rows
		.filter((r) => r.deletedAt !== null)
		.sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''));
}

function assertScope(scope: Scope, entity: { organisationId: Uuid }): void {
	if (entity.organisationId !== scope.organisationId) {
		throw new Error('organisation mismatch: refusing to write outside the scope');
	}
}

export class InMemoryRepositories implements Repositories {
	private readonly organisationRows = new Map<Uuid, Organisation>();
	private readonly memberRepo = new MemoryRepository<Member>();
	private readonly clientRepo = new MemoryRepository<Client>();
	private readonly contactRepo = new MemoryRepository<ContactPerson>();
	private readonly catalogRepo = new MemoryRepository<CatalogItem>();
	private readonly pipelineRepo = new MemoryRepository<Pipeline>();
	private readonly documentRepo = new MemoryRepository<Document>();
	private readonly lineRows = new Map<Uuid, DocumentLine[]>();
	private readonly paymentRepo = new MemoryRepository<Payment>();
	private readonly reminderRepo = new MemoryRepository<Reminder>();
	private readonly sequenceRepo = new MemoryRepository<NumberSequence>();
	private readonly projectRepo = new MemoryRepository<Project>();
	private readonly taskRepo = new MemoryRepository<Task>();
	private readonly timeEntryRepo = new MemoryRepository<TimeEntry>();
	private readonly timerRows = new Map<Uuid, Timer>();
	private readonly expenseRepo = new MemoryRepository<Expense>();
	readonly activityRows: Activity[] = [];
	private readonly templateRepo = new MemoryRepository<TextTemplate>();

	seedOrganisation(org: Organisation): void {
		this.organisationRows.set(org.id, structuredClone(org));
	}

	seedSequence(sequence: NumberSequence): void {
		this.sequenceRepo.rows.set(sequence.id, structuredClone(sequence));
	}

	seedMember(member: Member): void {
		this.memberRepo.rows.set(member.id, structuredClone(member));
	}

	seedTemplate(template: TextTemplate): void {
		this.templateRepo.rows.set(template.id, structuredClone(template));
	}

	readonly organisations = {
		findById: async (id: Uuid) => {
			const row = this.organisationRows.get(id);
			return row ? structuredClone(row) : null;
		},
		update: async (organisation: Organisation) => {
			this.organisationRows.set(organisation.id, structuredClone(organisation));
		}
	};

	readonly members = {
		findById: (scope: Scope, id: Uuid) => this.memberRepo.findById(scope, id),
		listByOrganisation: async (scope: Scope) => this.memberRepo.all(scope),
		update: (scope: Scope, member: Member) => this.memberRepo.update(scope, member)
	};

	readonly clients = Object.assign(this.clientRepo, {
		list: async (scope: Scope, options?: { includeDeleted?: boolean }) =>
			this.clientRepo.all(scope).filter((c) => options?.includeDeleted || c.deletedAt === null),
		listDeleted: async (scope: Scope) => deletedOf(this.clientRepo.all(scope))
	});

	readonly contactPersons = Object.assign(this.contactRepo, {
		listByClient: async (scope: Scope, clientId: Uuid) =>
			this.contactRepo.all(scope).filter((c) => c.clientId === clientId),
		list: async (scope: Scope) => this.contactRepo.all(scope),
		delete: async (scope: Scope, id: Uuid) => {
			const row = this.contactRepo.rows.get(id);
			if (row && row.organisationId === scope.organisationId) this.contactRepo.rows.delete(id);
		}
	});

	readonly catalogItems = Object.assign(this.catalogRepo, {
		list: async (scope: Scope, options?: { includeInactive?: boolean }) =>
			this.catalogRepo
				.all(scope)
				.filter((i) => i.deletedAt === null && (options?.includeInactive || i.isActive)),
		listDeleted: async (scope: Scope) => deletedOf(this.catalogRepo.all(scope))
	});

	readonly pipelines = Object.assign(this.pipelineRepo, {
		listByClient: async (scope: Scope, clientId: Uuid) =>
			this.pipelineRepo.all(scope).filter((p) => p.clientId === clientId),
		list: async (scope: Scope, options?: { includeArchived?: boolean }) =>
			this.pipelineRepo
				.all(scope)
				.filter((p) => p.deletedAt === null && (options?.includeArchived || p.archivedAt === null))
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
		listDeleted: async (scope: Scope) => deletedOf(this.pipelineRepo.all(scope))
	});

	readonly documents = Object.assign(this.documentRepo, {
		listByPipeline: async (scope: Scope, pipelineId: Uuid) =>
			this.documentRepo.all(scope).filter((d) => d.pipelineId === pipelineId),
		list: async (scope: Scope, options?: { type?: DocumentType }) =>
			this.documentRepo
				.all(scope)
				.filter((d) => d.deletedAt === null && (!options?.type || d.type === options.type))
				.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
		listSentOffersValidBefore: async (scope: Scope, date: IsoDate) =>
			this.documentRepo
				.all(scope)
				.filter(
					(d) =>
						d.type === 'offer' && d.status === 'sent' && d.deletedAt === null && d.validUntil < date
				),
		listDeleted: async (scope: Scope) => deletedOf(this.documentRepo.all(scope))
	});

	readonly documentLines = {
		listByDocument: async (scope: Scope, documentId: Uuid) => {
			const doc = await this.documentRepo.findById(scope, documentId);
			if (!doc) return [];
			return structuredClone(this.lineRows.get(documentId) ?? []);
		},
		listByDocuments: async (scope: Scope, documentIds: readonly Uuid[]) =>
			structuredClone(
				documentIds
					.flatMap((id) => this.lineRows.get(id) ?? [])
					.filter((line) => line.organisationId === scope.organisationId)
					.sort((a, b) => a.position - b.position)
			),
		replaceForDocument: async (scope: Scope, documentId: Uuid, lines: DocumentLine[]) => {
			const doc = await this.documentRepo.findById(scope, documentId);
			if (!doc) throw new Error(`unknown document ${documentId}`);
			if (doc.finalizedAt !== null) throw new Error('document is finalized');
			for (const line of lines) assertScope(scope, line);
			// Mirrors the database: time_entries.document_line_id is "on delete set null".
			const before = new Set((this.lineRows.get(documentId) ?? []).map((l) => l.id));
			const after = new Set(lines.map((l) => l.id));
			for (const entry of this.timeEntryRepo.rows.values()) {
				if (
					entry.documentLineId !== null &&
					before.has(entry.documentLineId) &&
					!after.has(entry.documentLineId)
				)
					entry.documentLineId = null;
			}
			this.lineRows.set(documentId, structuredClone(lines));
		},
		isUsedOnFinalizedDocument: async (
			scope: Scope,
			ref: { catalogItemId?: Uuid; projectId?: Uuid }
		) => {
			for (const doc of this.documentRepo.all(scope)) {
				if (doc.finalizedAt === null) continue;
				const lines = this.lineRows.get(doc.id) ?? [];
				if (
					lines.some(
						(l) =>
							(ref.catalogItemId && l.catalogItemId === ref.catalogItemId) ||
							(ref.projectId && l.projectId === ref.projectId)
					)
				) {
					return true;
				}
			}
			return false;
		}
	};

	readonly payments = Object.assign(this.paymentRepo, {
		listByDocument: async (scope: Scope, documentId: Uuid) =>
			this.paymentRepo.all(scope).filter((p) => p.documentId === documentId),
		listByDocuments: async (scope: Scope, documentIds: readonly Uuid[]) =>
			this.paymentRepo.all(scope).filter((p) => documentIds.includes(p.documentId)),
		list: async (scope: Scope) => this.paymentRepo.all(scope).filter((p) => p.deletedAt === null)
	});

	readonly reminders = Object.assign(this.reminderRepo, {
		listByDocument: async (scope: Scope, documentId: Uuid) =>
			this.reminderRepo.all(scope).filter((r) => r.documentId === documentId),
		listByDocuments: async (scope: Scope, documentIds: readonly Uuid[]) =>
			this.reminderRepo.all(scope).filter((r) => documentIds.includes(r.documentId))
	});

	readonly numberSequences = {
		findByType: async (scope: Scope, type: DocumentType) =>
			this.sequenceRepo.all(scope).find((s) => s.documentType === type) ?? null,
		allocate: async (
			scope: Scope,
			type: DocumentType,
			issueYear: number
		): Promise<Result<AllocatedNumber>> => {
			const sequence = this.sequenceRepo.all(scope).find((s) => s.documentType === type);
			if (!sequence)
				return err(domainError('precondition_failed', `No number sequence for ${type}`));
			const allocated = allocateNumber(sequence, issueYear);
			if (!allocated.ok) return allocated;
			this.sequenceRepo.rows.set(sequence.id, allocated.value.sequence);
			return ok({ number: allocated.value.number, value: allocated.value.value });
		},
		save: async (scope: Scope, sequence: NumberSequence) => {
			const current = this.sequenceRepo.rows.get(sequence.id);
			if (!current) throw new Error(`unknown sequence ${sequence.id}`);
			// the counter belongs to allocate()
			await this.sequenceRepo.update(scope, { ...sequence, nextValue: current.nextValue });
		}
	};

	readonly projects = Object.assign(this.projectRepo, {
		list: async (scope: Scope) => this.projectRepo.all(scope).filter((p) => p.deletedAt === null),
		listDeleted: async (scope: Scope) => deletedOf(this.projectRepo.all(scope))
	});

	readonly tasks = Object.assign(this.taskRepo, {
		list: async (scope: Scope) => this.taskRepo.all(scope).filter((t) => t.deletedAt === null),
		listDeleted: async (scope: Scope) => deletedOf(this.taskRepo.all(scope)),
		listByProject: async (scope: Scope, projectId: Uuid, options?: { includeDeleted?: boolean }) =>
			this.taskRepo
				.all(scope)
				.filter(
					(t) => t.projectId === projectId && (options?.includeDeleted || t.deletedAt === null)
				)
	});

	readonly timeEntries = Object.assign(this.timeEntryRepo, {
		listByIds: async (scope: Scope, ids: readonly Uuid[]) =>
			this.timeEntryRepo.all(scope).filter((e) => ids.includes(e.id)),
		listByDocumentLines: async (scope: Scope, documentLineIds: readonly Uuid[]) =>
			this.timeEntryRepo
				.all(scope)
				.filter((e) => e.documentLineId !== null && documentLineIds.includes(e.documentLineId)),
		listByProject: async (scope: Scope, projectId: Uuid, options?: { includeDeleted?: boolean }) =>
			this.timeEntryRepo
				.all(scope)
				.filter(
					(e) => e.projectId === projectId && (options?.includeDeleted || e.deletedAt === null)
				),
		listDeleted: async (scope: Scope) => deletedOf(this.timeEntryRepo.all(scope)),
		listByTask: async (scope: Scope, taskId: Uuid) =>
			this.timeEntryRepo.all(scope).filter((e) => e.taskId === taskId && e.deletedAt === null),
		listByProjects: async (scope: Scope, projectIds: readonly Uuid[]) =>
			this.timeEntryRepo
				.all(scope)
				.filter((e) => e.deletedAt === null && projectIds.includes(e.projectId)),
		listBetween: async (scope: Scope, from: IsoDate, to: IsoDate) =>
			this.timeEntryRepo
				.all(scope)
				.filter((e) => e.deletedAt === null && e.date >= from && e.date <= to)
				.sort((a, b) => b.date.localeCompare(a.date))
	});

	readonly timers = {
		findByMember: async (scope: Scope, memberId: Uuid) =>
			[...this.timerRows.values()].find(
				(t) => t.organisationId === scope.organisationId && t.memberId === memberId
			) ?? null,
		insert: async (scope: Scope, timer: Timer) => {
			assertScope(scope, timer);
			this.timerRows.set(timer.id, structuredClone(timer));
		},
		update: async (scope: Scope, timer: Timer) => {
			assertScope(scope, timer);
			this.timerRows.set(timer.id, structuredClone(timer));
		},
		delete: async (_scope: Scope, id: Uuid) => {
			this.timerRows.delete(id);
		}
	};

	readonly expenses = Object.assign(this.expenseRepo, {
		list: async (
			scope: Scope,
			options?: { from?: IsoDate | undefined; to?: IsoDate | undefined }
		) =>
			this.expenseRepo
				.all(scope)
				.filter(
					(e) =>
						e.deletedAt === null &&
						(!options?.from || e.date >= options.from) &&
						(!options?.to || e.date <= options.to)
				)
				.sort((a, b) => b.date.localeCompare(a.date)),
		listChildren: async (scope: Scope, parentExpenseId: Uuid) =>
			this.expenseRepo.all(scope).filter((e) => e.parentExpenseId === parentExpenseId),
		listOccurrenceDates: async (scope: Scope) =>
			this.expenseRepo
				.all(scope)
				.flatMap((e) =>
					e.parentExpenseId === null ? [] : [{ parentExpenseId: e.parentExpenseId, date: e.date }]
				),
		listRecurringTemplates: async (scope: Scope) =>
			this.expenseRepo
				.all(scope)
				.filter((e) => e.isRecurring && e.parentExpenseId === null && e.deletedAt === null),
		listDeleted: async (scope: Scope) => deletedOf(this.expenseRepo.all(scope)),
		insertOccurrence: async (scope: Scope, copy: Expense) => {
			// Mirrors the unique index on (parent_expense_id, date).
			const duplicate = this.expenseRepo
				.all(scope)
				.some((e) => e.parentExpenseId === copy.parentExpenseId && e.date === copy.date);
			if (duplicate) return false;
			await this.expenseRepo.insert(scope, copy);
			return true;
		}
	});

	private readonly emailLogRepo = new MemoryRepository<EmailLog>();
	readonly emailLog = {
		insert: (scope: Scope, entry: EmailLog) => this.emailLogRepo.insert(scope, entry),
		listByDocument: async (scope: Scope, documentId: Uuid) =>
			this.emailLogRepo.all(scope).filter((e) => e.documentId === documentId),
		countSince: async (scope: Scope, since: string) =>
			this.emailLogRepo.all(scope).filter((e) => e.sentAt >= since).length
	};

	private readonly followUpRepo = new MemoryRepository<FollowUp>();
	readonly followUps = Object.assign(this.followUpRepo, {
		listByClient: async (scope: Scope, clientId: Uuid) =>
			this.followUpRepo
				.all(scope)
				.filter((f) => f.clientId === clientId)
				.sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
		list: async (scope: Scope) =>
			this.followUpRepo.all(scope).sort((a, b) => a.dueOn.localeCompare(b.dueOn)),
		listPending: async (scope: Scope) =>
			this.followUpRepo
				.all(scope)
				.filter((f) => f.status === 'pending')
				.sort((a, b) => a.dueOn.localeCompare(b.dueOn))
	});

	readonly activities = {
		insert: async (scope: Scope, activity: Activity) => {
			assertScope(scope, activity);
			this.activityRows.push(structuredClone(activity));
		},
		listByClient: async (scope: Scope, clientId: Uuid) =>
			this.activityRows
				.filter((a) => a.organisationId === scope.organisationId && a.clientId === clientId)
				.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
		list: async (scope: Scope) =>
			this.activityRows
				.filter((a) => a.organisationId === scope.organisationId)
				.sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
	};

	readonly textTemplates = {
		find: async (scope: Scope, kind: TextTemplateKind, language: Language) =>
			this.templateRepo.all(scope).find((t) => t.kind === kind && t.language === language) ?? null,
		list: async (scope: Scope) => this.templateRepo.all(scope),
		save: async (scope: Scope, template: TextTemplate) => {
			assertScope(scope, template);
			this.templateRepo.rows.set(template.id, structuredClone(template));
		}
	};
}

/** FileStorage in memory: bytes by id, rows like the files table. */
export class InMemoryFileStorage implements FileStorage {
	readonly files = new Map<Uuid, { file: StoredFile; bytes: Uint8Array }>();
	puts = 0;

	constructor(
		private readonly ids: IdGenerator,
		private readonly clock: Clock
	) {}

	async put(
		scope: Scope,
		input: { kind: FileKind; bytes: Uint8Array; mime: string; name: string }
	): Promise<StoredFile> {
		this.puts += 1;
		const now = toIsoDateTime(this.clock.now());
		const file: StoredFile = {
			id: this.ids.next(),
			organisationId: scope.organisationId,
			createdAt: now,
			updatedAt: now,
			kind: input.kind,
			storagePath: `${scope.organisationId}/${input.kind}/${input.name}`,
			mime: input.mime,
			sizeBytes: input.bytes.byteLength,
			sha256: null
		};
		this.files.set(file.id, { file, bytes: new Uint8Array(input.bytes) });
		return file;
	}

	async get(scope: Scope, fileId: Uuid) {
		const entry = this.files.get(fileId);
		return entry && entry.file.organisationId === scope.organisationId
			? { file: entry.file, bytes: new Uint8Array(entry.bytes) }
			: null;
	}

	async delete(scope: Scope, fileId: Uuid) {
		const entry = this.files.get(fileId);
		if (entry && entry.file.organisationId === scope.organisationId) this.files.delete(fileId);
	}
}

/** Sequential ids for readable test output; still valid UUIDs. */
export function sequentialIds(): IdGenerator {
	let n = 0;
	return {
		next: () => {
			n += 1;
			return `00000000-0000-7000-8000-${String(n).padStart(12, '0')}` as Uuid;
		}
	};
}

/** Records what the use-cases would send; nothing leaves the process. */
export class InMemoryMailer implements Mailer {
	readonly sent: MailMessage[] = [];
	async send(message: MailMessage): Promise<{ messageId: string | null }> {
		this.sent.push(message);
		return { messageId: `mem-${this.sent.length}` };
	}
}

export function testContext(options?: {
	clock?: Clock;
	ids?: IdGenerator;
	repos?: InMemoryRepositories;
	files?: InMemoryFileStorage;
	mail?: InMemoryMailer | null;
}): UseCaseContext & {
	repos: InMemoryRepositories;
	files: InMemoryFileStorage;
	mail: InMemoryMailer | null;
} {
	const clock = options?.clock ?? fixedClock('2026-03-01T10:00:00Z');
	const ids = options?.ids ?? sequentialIds();
	return {
		clock,
		ids,
		repos: options?.repos ?? new InMemoryRepositories(),
		files: options?.files ?? new InMemoryFileStorage(ids, clock),
		mail: options?.mail === undefined ? new InMemoryMailer() : options.mail
	};
}
