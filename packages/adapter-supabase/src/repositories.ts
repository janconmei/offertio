import { fetchAllPages, type PagedQuery } from './pagination';
import type { PostgrestError } from '@supabase/supabase-js';
import type { z } from 'zod';
import {
	ActivitySchema,
	CatalogItemSchema,
	ClientSchema,
	ContactPersonSchema,
	DocumentLineSchema,
	DocumentSchema,
	ExpenseSchema,
	MemberSchema,
	NumberSequenceSchema,
	OrganisationSchema,
	PaymentSchema,
	PipelineSchema,
	ProjectSchema,
	ReminderSchema,
	TaskSchema,
	TextTemplateSchema,
	TimeEntrySchema,
	TimerSchema,
	domainError,
	err,
	ok,
	type AllocatedNumber,
	type DocumentType,
	type IsoDate,
	type Language,
	type Repositories,
	type Repository,
	type Result,
	type Scope,
	type TextTemplateKind,
	type Uuid,
	EmailLogSchema,
	FollowUpSchema
} from '@offertio/core';
import type { Db } from './client';
import { fromRow, fromRows, toRow } from './mappers';

/**
 * Repositories on supabase-js. Every query filters by organisation_id in addition
 * to RLS (Invariante 3: belt and braces). Rows are validated by the core schemas.
 */
export class SupabaseError extends Error {
	constructor(
		message: string,
		readonly table: string,
		readonly pgError: PostgrestError
	) {
		super(`${table}: ${message}`);
		this.name = 'SupabaseError';
	}
}

function raise(table: string, error: PostgrestError): never {
	throw new SupabaseError(error.message, table, error);
}

function fakeError(message: string): PostgrestError {
	return { message, details: '', hint: '', code: '', name: 'PostgrestError' } as PostgrestError;
}

function assertScope(scope: Scope, entity: { organisationId: Uuid }): void {
	if (entity.organisationId !== scope.organisationId) {
		throw new Error('organisation mismatch: refusing to write outside the scope');
	}
}

type Row = Record<string, unknown>;

class TableRepository<T extends { id: Uuid; organisationId: Uuid }> implements Repository<T> {
	constructor(
		protected readonly db: Db,
		protected readonly table: string,
		protected readonly schema: z.ZodType<T>
	) {}

	async findById(scope: Scope, id: Uuid): Promise<T | null> {
		const { data, error } = await this.query()
			.eq('organisation_id', scope.organisationId)
			.eq('id', id)
			.maybeSingle();
		if (error) raise(this.table, error);
		return data ? fromRow(this.schema, data as Row) : null;
	}

	async insert(scope: Scope, entity: T): Promise<void> {
		assertScope(scope, entity);
		const { error } = await this.db.from(this.table).insert(toRow(entity));
		if (error) raise(this.table, error);
	}

	async update(scope: Scope, entity: T): Promise<void> {
		assertScope(scope, entity);
		const { error, count } = await this.db
			.from(this.table)
			.update(toRow(entity), { count: 'exact' })
			.eq('organisation_id', scope.organisationId)
			.eq('id', entity.id);
		if (error) raise(this.table, error);
		if (count === 0) raise(this.table, fakeError('row not found for update'));
	}

	async delete(scope: Scope, id: Uuid): Promise<void> {
		const { error } = await this.db
			.from(this.table)
			.delete()
			.eq('organisation_id', scope.organisationId)
			.eq('id', id);
		if (error) raise(this.table, error);
	}

	protected query() {
		return this.db.from(this.table).select('*');
	}

	protected scoped(scope: Scope) {
		return this.query().eq('organisation_id', scope.organisationId);
	}

	/** Trashed rows, most recently trashed first. */
	protected trashed(scope: Scope) {
		return this.scoped(scope)
			.not('deleted_at', 'is', null)
			.order('deleted_at', { ascending: false });
	}

	protected async rows(
		builder: PromiseLike<{ data: unknown; error: PostgrestError | null }>
	): Promise<T[]> {
		const { rows, error } = await fetchAllPages(builder as unknown as PagedQuery);
		if (error) raise(this.table, error);
		return fromRows(this.schema, rows as Row[]);
	}
}

export function createRepositories(db: Db): Repositories {
	const clients = new (class extends TableRepository<z.infer<typeof ClientSchema>> {
		list(scope: Scope, options?: { includeDeleted?: boolean }) {
			let q = this.scoped(scope).order('name');
			if (!options?.includeDeleted) q = q.is('deleted_at', null);
			return this.rows(q);
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
	})(db, 'clients', ClientSchema);

	const contactPersons = new (class extends TableRepository<z.infer<typeof ContactPersonSchema>> {
		listByClient(scope: Scope, clientId: Uuid) {
			return this.rows(this.scoped(scope).eq('client_id', clientId).order('last_name'));
		}
		list(scope: Scope) {
			return this.rows(this.scoped(scope).order('last_name'));
		}
	})(db, 'contact_persons', ContactPersonSchema);

	const catalogItems = new (class extends TableRepository<z.infer<typeof CatalogItemSchema>> {
		list(scope: Scope, options?: { includeInactive?: boolean }) {
			let q = this.scoped(scope).is('deleted_at', null).order('name');
			if (!options?.includeInactive) q = q.eq('is_active', true);
			return this.rows(q);
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
	})(db, 'catalog_items', CatalogItemSchema);

	const pipelines = new (class extends TableRepository<z.infer<typeof PipelineSchema>> {
		listByClient(scope: Scope, clientId: Uuid) {
			return this.rows(
				this.scoped(scope).eq('client_id', clientId).order('created_at', { ascending: false })
			);
		}
		list(scope: Scope, options?: { includeArchived?: boolean }) {
			let q = this.scoped(scope).is('deleted_at', null).order('created_at', { ascending: false });
			if (!options?.includeArchived) q = q.is('archived_at', null);
			return this.rows(q);
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
	})(db, 'pipelines', PipelineSchema);

	const documents = new (class extends TableRepository<z.infer<typeof DocumentSchema>> {
		listByPipeline(scope: Scope, pipelineId: Uuid) {
			return this.rows(this.scoped(scope).eq('pipeline_id', pipelineId).order('created_at'));
		}
		listSentOffersValidBefore(scope: Scope, date: IsoDate) {
			return this.rows(
				this.scoped(scope)
					.eq('type', 'offer')
					.eq('status', 'sent')
					.is('deleted_at', null)
					.lt('valid_until', date)
			);
		}
		list(scope: Scope, options?: { type?: DocumentType }) {
			let q = this.scoped(scope).is('deleted_at', null).order('created_at', { ascending: false });
			if (options?.type) q = q.eq('type', options.type);
			return this.rows(q);
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
	})(db, 'documents', DocumentSchema);

	const payments = new (class extends TableRepository<z.infer<typeof PaymentSchema>> {
		listByDocument(scope: Scope, documentId: Uuid) {
			return this.rows(this.scoped(scope).eq('document_id', documentId).order('paid_on'));
		}
		listByDocuments(scope: Scope, documentIds: readonly Uuid[]) {
			if (documentIds.length === 0) return Promise.resolve([]);
			return this.rows(
				this.scoped(scope)
					.in('document_id', [...documentIds])
					.order('paid_on')
			);
		}
		list(scope: Scope) {
			return this.rows(this.scoped(scope).is('deleted_at', null).order('paid_on'));
		}
	})(db, 'payments', PaymentSchema);

	const reminders = new (class extends TableRepository<z.infer<typeof ReminderSchema>> {
		listByDocument(scope: Scope, documentId: Uuid) {
			return this.rows(this.scoped(scope).eq('document_id', documentId).order('level'));
		}
		listByDocuments(scope: Scope, documentIds: readonly Uuid[]) {
			if (documentIds.length === 0) return Promise.resolve([]);
			return this.rows(
				this.scoped(scope)
					.in('document_id', [...documentIds])
					.order('level')
			);
		}
	})(db, 'reminders', ReminderSchema);

	const projects = new (class extends TableRepository<z.infer<typeof ProjectSchema>> {
		list(scope: Scope) {
			return this.rows(this.scoped(scope).is('deleted_at', null).order('name'));
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
	})(db, 'projects', ProjectSchema);

	const tasks = new (class extends TableRepository<z.infer<typeof TaskSchema>> {
		list(scope: Scope) {
			return this.rows(this.scoped(scope).is('deleted_at', null).order('created_at'));
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
		listByProject(scope: Scope, projectId: Uuid, options?: { includeDeleted?: boolean }) {
			let q = this.scoped(scope).eq('project_id', projectId).order('created_at');
			if (!options?.includeDeleted) q = q.is('deleted_at', null);
			return this.rows(q);
		}
	})(db, 'tasks', TaskSchema);

	const timeEntries = new (class extends TableRepository<z.infer<typeof TimeEntrySchema>> {
		listByIds(scope: Scope, ids: readonly Uuid[]) {
			if (ids.length === 0) return Promise.resolve([]);
			return this.rows(this.scoped(scope).in('id', [...ids]));
		}
		listByDocumentLines(scope: Scope, documentLineIds: readonly Uuid[]) {
			if (documentLineIds.length === 0) return Promise.resolve([]);
			return this.rows(this.scoped(scope).in('document_line_id', [...documentLineIds]));
		}
		listByProject(scope: Scope, projectId: Uuid, options?: { includeDeleted?: boolean }) {
			let q = this.scoped(scope).eq('project_id', projectId).order('date');
			if (!options?.includeDeleted) q = q.is('deleted_at', null);
			return this.rows(q);
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
		listByTask(scope: Scope, taskId: Uuid) {
			return this.rows(
				this.scoped(scope).eq('task_id', taskId).is('deleted_at', null).order('date')
			);
		}
		listByProjects(scope: Scope, projectIds: readonly Uuid[]) {
			if (projectIds.length === 0) return Promise.resolve([]);
			return this.rows(
				this.scoped(scope)
					.is('deleted_at', null)
					.in('project_id', [...projectIds])
			);
		}
		listBetween(scope: Scope, from: IsoDate, to: IsoDate) {
			return this.rows(
				this.scoped(scope)
					.is('deleted_at', null)
					.gte('date', from)
					.lte('date', to)
					.order('date', { ascending: false })
			);
		}
	})(db, 'time_entries', TimeEntrySchema);

	const expenses = new (class extends TableRepository<z.infer<typeof ExpenseSchema>> {
		listChildren(scope: Scope, parentExpenseId: Uuid) {
			return this.rows(this.scoped(scope).eq('parent_expense_id', parentExpenseId));
		}
		async listOccurrenceDates(scope: Scope) {
			const { rows, error } = await fetchAllPages(
				this.db
					.from(this.table)
					.select('parent_expense_id,date')
					.eq('organisation_id', scope.organisationId)
					.not('parent_expense_id', 'is', null) as unknown as PagedQuery
			);
			if (error) raise(this.table, error);
			return (rows as Row[]).map((r) => ({
				parentExpenseId: r['parent_expense_id'] as Uuid,
				date: r['date'] as IsoDate
			}));
		}
		listRecurringTemplates(scope: Scope) {
			return this.rows(
				this.scoped(scope)
					.eq('is_recurring', true)
					.is('parent_expense_id', null)
					.is('deleted_at', null)
			);
		}
		list(scope: Scope, options?: { from?: IsoDate | undefined; to?: IsoDate | undefined }) {
			let q = this.scoped(scope).is('deleted_at', null).order('date', { ascending: false });
			if (options?.from) q = q.gte('date', options.from);
			if (options?.to) q = q.lte('date', options.to);
			return this.rows(q);
		}
		listDeleted(scope: Scope) {
			return this.rows(this.trashed(scope));
		}
		async insertOccurrence(scope: Scope, copy: z.infer<typeof ExpenseSchema>) {
			assertScope(scope, copy);
			const { data, error } = await this.db
				.from('expenses')
				.upsert(toRow(copy), { onConflict: 'parent_expense_id,date', ignoreDuplicates: true })
				.select('id');
			if (error) raise('expenses', error);
			return (data ?? []).length > 0;
		}
	})(db, 'expenses', ExpenseSchema);

	const emailLog = new (class extends TableRepository<z.infer<typeof EmailLogSchema>> {
		listByDocument(scope: Scope, documentId: Uuid) {
			return this.rows(
				this.scoped(scope).eq('document_id', documentId).order('sent_at', { ascending: false })
			);
		}
		async countSince(scope: Scope, since: string) {
			const { count, error } = await this.db
				.from('email_log')
				.select('id', { count: 'exact', head: true })
				.eq('organisation_id', scope.organisationId)
				.gte('sent_at', since);
			if (error) raise('email_log', error);
			return count ?? 0;
		}
	})(db, 'email_log', EmailLogSchema);

	const followUps = new (class extends TableRepository<z.infer<typeof FollowUpSchema>> {
		listByClient(scope: Scope, clientId: Uuid) {
			return this.rows(this.scoped(scope).eq('client_id', clientId).order('due_on'));
		}
		list(scope: Scope) {
			return this.rows(this.scoped(scope).order('due_on'));
		}
		listPending(scope: Scope) {
			return this.rows(this.scoped(scope).eq('status', 'pending').order('due_on'));
		}
	})(db, 'follow_ups', FollowUpSchema);

	const members = new TableRepository<z.infer<typeof MemberSchema>>(db, 'members', MemberSchema);
	const timers = new TableRepository<z.infer<typeof TimerSchema>>(db, 'timers', TimerSchema);

	return {
		organisations: {
			async findById(id: Uuid) {
				const { data, error } = await db
					.from('organisations')
					.select('*')
					.eq('id', id)
					.maybeSingle();
				if (error) raise('organisations', error);
				return data ? fromRow(OrganisationSchema, data as Row) : null;
			},
			async update(organisation) {
				const { error } = await db
					.from('organisations')
					.update(toRow(organisation))
					.eq('id', organisation.id);
				if (error) raise('organisations', error);
			}
		},
		members: {
			findById: (scope, id) => members.findById(scope, id),
			async listByOrganisation(scope) {
				const { data, error } = await db
					.from('members')
					.select('*')
					.eq('organisation_id', scope.organisationId);
				if (error) raise('members', error);
				return fromRows(MemberSchema, (data ?? []) as Row[]);
			},
			update: (scope, member) => members.update(scope, member)
		},
		clients,
		contactPersons,
		catalogItems,
		pipelines,
		documents,
		documentLines: {
			async listByDocument(scope, documentId) {
				const { data, error } = await db
					.from('document_lines')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.eq('document_id', documentId)
					.order('position');
				if (error) raise('document_lines', error);
				return fromRows(DocumentLineSchema, (data ?? []) as Row[]);
			},
			async listByDocuments(scope, documentIds) {
				if (documentIds.length === 0) return [];
				const query = db
					.from('document_lines')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.in('document_id', [...documentIds])
					.order('document_id')
					.order('position');
				const { rows, error } = await fetchAllPages(query as unknown as PagedQuery);
				if (error) raise('document_lines', error);
				return fromRows(DocumentLineSchema, rows as Row[]);
			},
			async replaceForDocument(scope, documentId, lines) {
				for (const line of lines) assertScope(scope, line);
				for (const line of lines) {
					if (line.documentId !== documentId) throw new Error('line belongs to another document');
				}
				// Upsert first, then drop what is gone: lines keep their ids, so billed time
				// entries (document_line_id, on delete set null) stay attached. The freeze
				// trigger refuses both statements on finalized documents.
				if (lines.length > 0) {
					const up = await db.from('document_lines').upsert(
						lines.map((l) => toRow(l)),
						{ onConflict: 'id' }
					);
					if (up.error) raise('document_lines', up.error);
				}
				let del = db
					.from('document_lines')
					.delete()
					.eq('organisation_id', scope.organisationId)
					.eq('document_id', documentId);
				if (lines.length > 0) del = del.not('id', 'in', `(${lines.map((l) => l.id).join(',')})`);
				const { error } = await del;
				if (error) raise('document_lines', error);
			},
			async isUsedOnFinalizedDocument(scope, ref) {
				if (!ref.catalogItemId && !ref.projectId) return false;
				let q = db
					.from('document_lines')
					.select('id, documents!inner(finalized_at)', { count: 'exact', head: true })
					.eq('organisation_id', scope.organisationId)
					.not('documents.finalized_at', 'is', null);
				if (ref.catalogItemId) q = q.eq('catalog_item_id', ref.catalogItemId);
				if (ref.projectId) q = q.eq('project_id', ref.projectId);
				const { count, error } = await q;
				if (error) raise('document_lines', error);
				return (count ?? 0) > 0;
			}
		},
		payments,
		reminders,
		numberSequences: {
			async findByType(scope, type: DocumentType) {
				const { data, error } = await db
					.from('number_sequences')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.eq('document_type', type)
					.maybeSingle();
				if (error) raise('number_sequences', error);
				return data ? fromRow(NumberSequenceSchema, data as Row) : null;
			},
			async allocate(
				scope,
				type: DocumentType,
				issueYear: number
			): Promise<Result<AllocatedNumber>> {
				const { data, error } = await db.rpc('allocate_document_number', {
					p_organisation_id: scope.organisationId,
					p_type: type,
					p_issue_year: issueYear
				});
				if (error) {
					if (/before the sequence year/.test(error.message)) {
						return err(
							domainError(
								'precondition_failed',
								'Issue year lies before the current sequence year',
								{ issueYear }
							)
						);
					}
					if (/too far ahead/.test(error.message)) {
						return err(
							domainError('precondition_failed', 'Issue year is too far ahead', { issueYear })
						);
					}
					if (/no number sequence/.test(error.message)) {
						return err(domainError('precondition_failed', `No number sequence for ${type}`));
					}
					raise('allocate_document_number', error);
				}
				const row = (Array.isArray(data) ? data[0] : data) as
					{ number: string; value: number } | undefined;
				if (!row) raise('allocate_document_number', fakeError('empty result'));
				return ok({ number: row.number, value: Number(row.value) });
			},
			async save(scope, sequence) {
				assertScope(scope, sequence);
				// next_value stays with allocate(); members cannot write the table directly (RLS).
				const { error } = await db.rpc('update_number_sequence', {
					p_sequence_id: sequence.id,
					p_prefix: sequence.prefix,
					p_pattern: sequence.pattern,
					p_year: sequence.year
				});
				if (error) raise('update_number_sequence', error);
			}
		},
		projects,
		tasks,
		timeEntries,
		timers: {
			async findByMember(scope, memberId) {
				const { data, error } = await db
					.from('timers')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.eq('member_id', memberId)
					.maybeSingle();
				if (error) raise('timers', error);
				return data ? fromRow(TimerSchema, data as Row) : null;
			},
			insert: (scope, timer) => timers.insert(scope, timer),
			update: (scope, timer) => timers.update(scope, timer),
			delete: (scope, id) => timers.delete(scope, id)
		},
		expenses,
		emailLog,
		followUps,
		activities: {
			async insert(scope, activity) {
				assertScope(scope, activity);
				const { error } = await db.from('activities').insert(toRow(ActivitySchema.parse(activity)));
				if (error) raise('activities', error);
			},
			async listByClient(scope, clientId) {
				const { data, error } = await db
					.from('activities')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.eq('client_id', clientId)
					.order('occurred_at', { ascending: false });
				if (error) raise('activities', error);
				return fromRows(ActivitySchema, (data ?? []) as Row[]);
			},
			async list(scope) {
				const query = db
					.from('activities')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.order('occurred_at', { ascending: false });
				const { rows, error } = await fetchAllPages(query as unknown as PagedQuery);
				if (error) raise('activities', error);
				return fromRows(ActivitySchema, rows as Row[]);
			}
		},
		textTemplates: {
			async find(scope, kind: TextTemplateKind, language: Language) {
				const { data, error } = await db
					.from('text_templates')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.eq('kind', kind)
					.eq('language', language)
					.maybeSingle();
				if (error) raise('text_templates', error);
				return data ? fromRow(TextTemplateSchema, data as Row) : null;
			},
			async list(scope) {
				const { data, error } = await db
					.from('text_templates')
					.select('*')
					.eq('organisation_id', scope.organisationId)
					.order('kind');
				if (error) raise('text_templates', error);
				return fromRows(TextTemplateSchema, (data ?? []) as Row[]);
			},
			async save(scope, template) {
				assertScope(scope, template);
				const { error } = await db
					.from('text_templates')
					.upsert(toRow(template), { onConflict: 'id' });
				if (error) raise('text_templates', error);
			}
		}
	};
}
