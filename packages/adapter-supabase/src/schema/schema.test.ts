import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { applyMigration, asUser, createTestDb, signUp } from './test-db';

const USER_A = '00000000-0000-4000-8000-00000000000a';
const USER_B = '00000000-0000-4000-8000-00000000000b';

let db: PGlite;
let orgA: { organisationId: string; memberId: string };
let orgB: { organisationId: string; memberId: string };

async function failsWith(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
	await expect(promise).rejects.toThrow(pattern);
}

describe('v2 schema', () => {
	beforeAll(async () => {
		db = await createTestDb();
		orgA = await signUp(db, USER_A, 'a@example.ch', { company_name: 'Studio A' });
		orgB = await signUp(db, USER_B, 'b@example.ch');
	}, 60_000);

	afterAll(async () => {
		await db.close();
	});

	it('creates organisation, owner, number sequences and a free subscription on signup', async () => {
		const org = await db.query<{ name: string; email: string; round_total_to_5: boolean }>(
			'select name, email, round_total_to_5 from v2.organisations where id = $1',
			[orgA.organisationId]
		);
		expect(org.rows[0]).toEqual({
			name: 'Studio A',
			email: 'a@example.ch',
			round_total_to_5: true
		});
		const sequences = await db.query<{ document_type: string; prefix: string; next_value: number }>(
			'select document_type, prefix, next_value from v2.number_sequences where organisation_id = $1 order by document_type::text',
			[orgA.organisationId]
		);
		expect(sequences.rows).toEqual([
			{ document_type: 'credit_note', prefix: 'CN-', next_value: 1 },
			{ document_type: 'delivery_note', prefix: 'DN-', next_value: 1 },
			{ document_type: 'invoice', prefix: 'INV-', next_value: 1 },
			{ document_type: 'offer', prefix: 'OFF-', next_value: 1 }
		]);
		const sub = await db.query<{ tier: string }>(
			'select tier from v2.subscriptions where organisation_id = $1',
			[orgA.organisationId]
		);
		expect(sub.rows[0]?.tier).toBe('free');
		const fallbackName = await db.query<{ name: string }>(
			'select name from v2.organisations where id = $1',
			[orgB.organisationId]
		);
		expect(fallbackName.rows[0]?.name).toBe('b@example.ch');
	});

	it('isolates organisations through RLS', async () => {
		await asUser(db, USER_A, async () => {
			await db.query(
				`insert into v2.clients (id, organisation_id, type, name, postal_code, city) values ('00000000-0000-4000-8000-0000000000c1', $1, 'company', 'Kunde A', '8000', 'Zürich')`,
				[orgA.organisationId]
			);
		});
		const seenByA = await asUser(db, USER_A, () => db.query('select id from v2.clients'));
		const seenByB = await asUser(db, USER_B, () => db.query('select id from v2.clients'));
		const anonymous = await asUser(db, null, () => db.query('select id from v2.clients'));
		expect(seenByA.rows).toHaveLength(1);
		expect(seenByB.rows).toHaveLength(0);
		expect(anonymous.rows).toHaveLength(0);

		// B cannot write into A's organisation, not even with a foreign organisation_id
		await failsWith(
			asUser(db, USER_B, () =>
				db.query(
					`insert into v2.clients (id, organisation_id, type, name, postal_code, city) values ('00000000-0000-4000-8000-0000000000c2', $1, 'company', 'Eindringling', '8000', 'Zürich')`,
					[orgA.organisationId]
				)
			),
			/row-level security/
		);
		const orgs = await asUser(db, USER_B, () => db.query('select id from v2.organisations'));
		expect(orgs.rows).toEqual([{ id: orgB.organisationId }]);
	});

	it('allocates numbers under lock, formats the pattern and never rewinds yearly sequences', async () => {
		const first = await asUser(db, USER_A, () =>
			db.query<{ number: string; value: number }>(
				'select * from v2.allocate_document_number($1, $2, $3)',
				[orgA.organisationId, 'invoice', 2026]
			)
		);
		expect(first.rows[0]).toEqual({ number: 'INV-2026-001', value: 1 });
		const second = await asUser(db, USER_A, () =>
			db.query<{ number: string }>('select * from v2.allocate_document_number($1, $2, $3)', [
				orgA.organisationId,
				'invoice',
				2027
			])
		);
		expect(second.rows[0]?.number).toBe('INV-2027-002');

		// members cannot touch the counter directly
		await failsWith(
			asUser(db, USER_A, () =>
				db.query('update v2.number_sequences set next_value = 1 where organisation_id = $1', [
					orgA.organisationId
				])
			),
			/permission denied|row-level security/
		);
		// strangers get nothing
		await failsWith(
			asUser(db, USER_B, () =>
				db.query('select * from v2.allocate_document_number($1, $2, $3)', [
					orgA.organisationId,
					'invoice',
					2026
				])
			),
			/not a member/
		);

		// yearly sequence: forward resets, backward refuses
		await db.query(
			`update v2.number_sequences set year = 2026, next_value = 5 where organisation_id = $1 and document_type = 'offer'`,
			[orgA.organisationId]
		);
		const same = await asUser(db, USER_A, () =>
			db.query<{ number: string }>('select * from v2.allocate_document_number($1, $2, $3)', [
				orgA.organisationId,
				'offer',
				2026
			])
		);
		expect(same.rows[0]?.number).toBe('OFF-2026-005');
		const rolled = await asUser(db, USER_A, () =>
			db.query<{ number: string }>('select * from v2.allocate_document_number($1, $2, $3)', [
				orgA.organisationId,
				'offer',
				2027
			])
		);
		expect(rolled.rows[0]?.number).toBe('OFF-2027-001');
		await failsWith(
			asUser(db, USER_A, () =>
				db.query('select * from v2.allocate_document_number($1, $2, $3)', [
					orgA.organisationId,
					'offer',
					2026
				])
			),
			/before the sequence year/
		);
		await failsWith(
			db.query(
				`update v2.number_sequences set pattern = '{prefix}{n:3}' where organisation_id = $1 and document_type = 'offer'`,
				[orgA.organisationId]
			),
			/check constraint/
		);
	});

	it('formats number patterns like the core', async () => {
		const rows = await db.query<{ a: string; b: string; c: string }>(
			`select v2.format_document_number('{prefix}{year}-{n:3}', 'OFF-', 2026, 7) as a,
			        v2.format_document_number('{prefix}{n:5}', 'R', 2026, 42) as b,
			        v2.format_document_number('{n}/{year}', '', 2026, 7) as c`
		);
		expect(rows.rows[0]).toEqual({ a: 'OFF-2026-007', b: 'R00042', c: '7/2026' });
	});

	describe('documents', () => {
		const pipelineId = '00000000-0000-4000-8000-0000000000d1';
		const draftId = '00000000-0000-4000-8000-0000000000d2';
		const finalId = '00000000-0000-4000-8000-0000000000d3';
		const snapshot = JSON.stringify({ name: 'x' });

		beforeAll(async () => {
			await asUser(db, USER_A, async () => {
				await db.query(
					`insert into v2.pipelines (id, organisation_id, client_id, title) values ($1, $2, '00000000-0000-4000-8000-0000000000c1', 'Job')`,
					[pipelineId, orgA.organisationId]
				);
				await db.query(
					`insert into v2.documents (id, organisation_id, pipeline_id, type, status, issue_date, vat_enabled, created_by, due_date, payment_terms_days)
					 values ($1, $2, $3, 'invoice', 'draft', '2026-03-01', false, $4, '2026-03-31', 30)`,
					[draftId, orgA.organisationId, pipelineId, orgA.memberId]
				);
				await db.query(
					`insert into v2.documents (id, organisation_id, pipeline_id, type, status, issue_date, vat_enabled, created_by, due_date, payment_terms_days, total)
					 values ($1, $2, $3, 'invoice', 'draft', '2026-03-01', false, $4, '2026-03-31', 30, 10000)`,
					[finalId, orgA.organisationId, pipelineId, orgA.memberId]
				);
				await db.query(
					`update v2.documents set status = 'sent', number = 'INV-2026-099', finalized_at = now(), sender_snapshot = $2, client_snapshot = $2, qr_reference_type = 'NON' where id = $1`,
					[finalId, snapshot]
				);
			});
		});

		it('rejects rows that break the finalization invariants', async () => {
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(`update v2.documents set number = 'INV-2026-100' where id = $1`, [draftId])
				),
				/check constraint/
			);
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(`update v2.documents set status = 'sent' where id = $1`, [draftId])
				),
				/check constraint/
			);
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(
						`insert into v2.documents (id, organisation_id, pipeline_id, type, status, issue_date, vat_enabled, created_by) values (gen_random_uuid(), $1, $2, 'offer', 'draft', '2026-03-01', false, $3)`,
						[orgA.organisationId, pipelineId, orgA.memberId]
					)
				),
				/check constraint/
			);
		});

		it('allows a cancelled draft without number or finalization (Status je Typ)', async () => {
			await asUser(db, USER_A, () =>
				db.query(`update v2.documents set status = 'cancelled' where id = $1`, [draftId])
			);
			const row = await db.query<{ status: string; finalized_at: string | null }>(
				'select status, finalized_at from v2.documents where id = $1',
				[draftId]
			);
			expect(row.rows[0]).toEqual({ status: 'cancelled', finalized_at: null });
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(`update v2.documents set status = 'draft' where id = $1`, [finalId])
				),
				/check constraint/
			);
			await asUser(db, USER_A, () =>
				db.query(`update v2.documents set status = 'draft' where id = $1`, [draftId])
			);
		});

		it('rejects a second document with the same number', async () => {
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(
						`update v2.documents set status = 'sent', number = 'INV-2026-099', finalized_at = now(), sender_snapshot = $2, client_snapshot = $2, qr_reference_type = 'NON' where id = $1`,
						[draftId, snapshot]
					)
				),
				/duplicate key/
			);
		});

		it('freezes finalized documents but allows status, timestamps and the first pdf', async () => {
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(`update v2.documents set total = 5 where id = $1`, [finalId])
				),
				/finalized and cannot be changed/
			);
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(`update v2.documents set notes = 'x' where id = $1`, [finalId])
				),
				/finalized and cannot be changed/
			);
			await asUser(db, USER_A, () =>
				db.query(`update v2.documents set status = 'paid' where id = $1`, [finalId])
			);
			await asUser(db, USER_A, async () => {
				await db.query(
					`insert into v2.files (id, organisation_id, kind, storage_path, mime) values ('00000000-0000-4000-8000-0000000000f1', $1, 'document_pdf', 'a/b.pdf', 'application/pdf')`,
					[orgA.organisationId]
				);
				await db.query(
					`update v2.documents set pdf_file_id = '00000000-0000-4000-8000-0000000000f1' where id = $1`,
					[finalId]
				);
			});
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(`update v2.documents set pdf_file_id = null where id = $1`, [finalId])
				),
				/finalized and cannot be changed/
			);
			// drafts stay editable
			await asUser(db, USER_A, () =>
				db.query(`update v2.documents set notes = 'edit' where id = $1`, [draftId])
			);
		});

		it('freezes the lines of finalized documents and lets the migration bypass it', async () => {
			const insertLine = (documentId: string) =>
				db.query(
					`insert into v2.document_lines (id, organisation_id, document_id, position, name, quantity, unit, unit_price, vat_rate, line_total)
					 values (gen_random_uuid(), $1, $2, 1, 'Arbeit', 1, 'hour', 100, 0, 100)`,
					[orgA.organisationId, documentId]
				);
			await asUser(db, USER_A, () => insertLine(draftId));
			await failsWith(
				asUser(db, USER_A, () => insertLine(finalId)),
				/finalized document/
			);
			await db.transaction(async (tx) => {
				await tx.query(`select set_config('v2.bypass_freeze', 'on', true)`);
				await tx.query(
					`insert into v2.document_lines (id, organisation_id, document_id, position, name, quantity, unit, unit_price, vat_rate, line_total)
					 values (gen_random_uuid(), $1, $2, 1, 'Migriert', 1, 'hour', 100, 7.7, 100)`,
					[orgA.organisationId, finalId]
				);
			});
			const lines = await db.query('select id from v2.document_lines where document_id = $1', [
				finalId
			]);
			expect(lines.rows).toHaveLength(1);
			// bypass is transaction-local
			await failsWith(
				asUser(db, USER_A, () => insertLine(finalId)),
				/finalized document/
			);
		});

		it('enforces payment and reminder rules', async () => {
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(
						`insert into v2.payments (id, organisation_id, document_id, amount, paid_on, created_by) values (gen_random_uuid(), $1, $2, 0, '2026-03-05', $3)`,
						[orgA.organisationId, finalId, orgA.memberId]
					)
				),
				/check constraint/
			);
			await asUser(db, USER_A, () =>
				db.query(
					`insert into v2.reminders (id, organisation_id, document_id, level, issued_on, due_on, text, created_by) values (gen_random_uuid(), $1, $2, 1, '2026-04-01', '2026-04-11', 'Bitte zahlen', $3)`,
					[orgA.organisationId, finalId, orgA.memberId]
				)
			);
			await failsWith(
				asUser(db, USER_A, () =>
					db.query(
						`insert into v2.reminders (id, organisation_id, document_id, level, issued_on, due_on, text, created_by) values (gen_random_uuid(), $1, $2, 1, '2026-04-02', '2026-04-12', 'Nochmals', $3)`,
						[orgA.organisationId, finalId, orgA.memberId]
					)
				),
				/duplicate key/
			);
		});
	});

	it('lets only owners add members or change roles; members edit their own names', async () => {
		const USER_C = '00000000-0000-4000-8000-00000000000c';
		await signUp(db, USER_C, 'c@example.ch');
		const memberId = '00000000-0000-4000-8000-0000000000c1';
		// A plain member of org B (USER_B is its owner) cannot add anyone to org A.
		await failsWith(
			asUser(db, USER_B, () =>
				db.query(
					`insert into v2.members (id, organisation_id, user_id, role) values ($1, $2, $3, 'member')`,
					[memberId, orgA.organisationId, USER_C]
				)
			),
			/row-level security/
		);
		await asUser(db, USER_A, () =>
			db.query(
				`insert into v2.members (id, organisation_id, user_id, role) values ($1, $2, $3, 'member')`,
				[memberId, orgA.organisationId, USER_C]
			)
		);
		await failsWith(
			asUser(db, USER_C, () =>
				db.query(`update v2.members set role = 'owner' where id = $1`, [memberId])
			),
			/only owners change roles/
		);
		await failsWith(
			asUser(db, USER_C, () =>
				db.query(
					`insert into v2.members (id, organisation_id, user_id, role) values (gen_random_uuid(), $1, $2, 'owner')`,
					[orgA.organisationId, USER_B]
				)
			),
			/row-level security/
		);
		await asUser(db, USER_C, () =>
			db.query(`update v2.members set first_name = 'Cem' where id = $1`, [memberId])
		);
		await asUser(db, USER_A, () =>
			db.query(`update v2.members set role = 'admin' where id = $1`, [memberId])
		);
		const row = await db.query<{ role: string; first_name: string }>(
			'select role, first_name from v2.members where id = $1',
			[memberId]
		);
		expect(row.rows[0]).toEqual({ role: 'admin', first_name: 'Cem' });
		// Delete policies filter silently: another organisation's owner touches nothing.
		await asUser(db, USER_B, () => db.query(`delete from v2.members where id = $1`, [memberId]));
		expect(
			(await db.query('select 1 from v2.members where id = $1', [memberId])).rows
		).toHaveLength(1);
		await asUser(db, USER_A, () => db.query(`delete from v2.members where id = $1`, [memberId]));
		expect(
			(await db.query('select 1 from v2.members where id = $1', [memberId])).rows
		).toHaveLength(0);
	});

	it('generates recurring expense copies once per template and date (on conflict do nothing)', async () => {
		const template = '00000000-0000-4000-8000-00000000e001';
		const insert = (id: string, parent: string | null, date: string) =>
			asUser(db, USER_A, () =>
				db.query<{ id: string }>(
					`insert into v2.expenses (id, organisation_id, category, vendor, description, amount, date, is_recurring, recurrence_interval, parent_expense_id)
					 values ($1, $2, 'software', 'Host', 'Server', 2000, $3, $4, $5, $6)
					 on conflict (parent_expense_id, date) do nothing
					 returning id`,
					[
						id,
						orgA.organisationId,
						date,
						parent === null,
						parent === null ? 'monthly' : null,
						parent
					]
				)
			);
		expect((await insert(template, null, '2026-02-01')).rows).toHaveLength(1);
		// A second template on the same date: NULL parents never collide.
		expect(
			(await insert('00000000-0000-4000-8000-00000000e002', null, '2026-02-01')).rows
		).toHaveLength(1);
		expect(
			(await insert('00000000-0000-4000-8000-00000000e003', template, '2026-03-01')).rows
		).toHaveLength(1);
		expect(
			(await insert('00000000-0000-4000-8000-00000000e004', template, '2026-03-01')).rows
		).toHaveLength(0);
	});

	it('never leaves an organisation without an owner', async () => {
		const owner = await db.query<{ id: string }>(
			'select id from v2.members where organisation_id = $1 and role = $2',
			[orgA.organisationId, 'owner']
		);
		const ownerId = owner.rows[0]!.id;
		await failsWith(
			asUser(db, USER_A, () =>
				db.query(`update v2.members set role = 'admin' where id = $1`, [ownerId])
			),
			/last owner/
		);
		await failsWith(
			asUser(db, USER_A, () => db.query(`delete from v2.members where id = $1`, [ownerId])),
			/last owner/
		);
		expect(
			(await db.query('select role from v2.members where id = $1', [ownerId])).rows[0]
		).toEqual({ role: 'owner' });
	});

	it('bootstraps an organisation for a user that predates v2, exactly once', async () => {
		const USER_D = '00000000-0000-4000-8000-00000000000d';
		const created = await signUp(db, USER_D, 'd@example.ch', { full_name: 'Dora Dritte' });
		// Simulate a pre-v2 user: the trigger's organisation is gone.
		await db.query('delete from v2.organisations where id = $1', [created.organisationId]);
		expect(
			(await db.query('select 1 from v2.members where user_id = $1', [USER_D])).rows
		).toHaveLength(0);
		await failsWith(
			asUser(db, null, () => db.query('select v2.ensure_own_organisation()')),
			/not signed in/
		);
		const first = await asUser(db, USER_D, () =>
			db.query<{ ensure_own_organisation: string }>('select v2.ensure_own_organisation()')
		);
		const second = await asUser(db, USER_D, () =>
			db.query<{ ensure_own_organisation: string }>('select v2.ensure_own_organisation()')
		);
		expect(first.rows[0]?.ensure_own_organisation).toBe(second.rows[0]?.ensure_own_organisation);
		const org = await db.query<{ name: string; role: string; sequences: number }>(
			`select o.name, m.role, (select count(*)::int from v2.number_sequences s where s.organisation_id = o.id) as sequences
			 from v2.members m join v2.organisations o on o.id = m.organisation_id where m.user_id = $1`,
			[USER_D]
		);
		expect(org.rows).toEqual([{ name: 'Dora Dritte', role: 'owner', sequences: 4 }]);
		await failsWith(
			asUser(db, USER_D, () =>
				db.query("select v2.bootstrap_organisation($1, 'x@y.ch', '{}')", [USER_D])
			),
			/permission denied/
		);
	});

	it('rejects file rows with mimes the app does not serve', async () => {
		await failsWith(
			asUser(db, USER_A, () =>
				db.query(
					`insert into v2.files (id, organisation_id, kind, storage_path, mime, size_bytes)
					 values (gen_random_uuid(), $1, 'logo', 'x/logo/a.svg', 'image/svg+xml', 10)`,
					[orgA.organisationId]
				)
			),
			/files_mime_check/
		);
	});

	it('lets owners add other users only as pending invitations, which never win the login', async () => {
		const USER_E = '00000000-0000-4000-8000-00000000000e';
		const invited = await signUp(db, USER_E, 'e@example.ch');
		// Owner of A inserts E as accepted member of A: refused; as invitation: allowed.
		await failsWith(
			asUser(db, USER_A, () =>
				db.query(
					`insert into v2.members (id, organisation_id, user_id, role, accepted_at) values (gen_random_uuid(), $1, $2, 'member', now())`,
					[orgA.organisationId, USER_E]
				)
			),
			/row-level security/
		);
		await asUser(db, USER_A, () =>
			db.query(
				`insert into v2.members (id, organisation_id, user_id, role) values ('00000000-0000-4000-8000-0000000000e1', $1, $2, 'member')`,
				[orgA.organisationId, USER_E]
			)
		);
		// E's own organisation stays E's login target.
		const own = await asUser(db, USER_E, () =>
			db.query<{ ensure_own_organisation: string }>('select v2.ensure_own_organisation()')
		);
		expect(own.rows[0]?.ensure_own_organisation).toBe(invited.memberId);
		await asUser(db, USER_A, () =>
			db.query(`delete from v2.members where id = '00000000-0000-4000-8000-0000000000e1'`)
		);
	});

	it('keeps updated_at current and one primary contact per client', async () => {
		await asUser(db, USER_A, async () => {
			await db.query(
				`insert into v2.contact_persons (id, organisation_id, client_id, first_name, last_name, is_primary) values ('00000000-0000-4000-8000-0000000000e1', $1, '00000000-0000-4000-8000-0000000000c1', 'Lea', 'Keller', true)`,
				[orgA.organisationId]
			);
		});
		await failsWith(
			asUser(db, USER_A, () =>
				db.query(
					`insert into v2.contact_persons (id, organisation_id, client_id, first_name, last_name, is_primary) values ('00000000-0000-4000-8000-0000000000e2', $1, '00000000-0000-4000-8000-0000000000c1', 'Max', 'Muster', true)`,
					[orgA.organisationId]
				)
			),
			/duplicate key/
		);
		const before = await db.query<{ updated_at: Date }>(
			`select updated_at from v2.clients where id = '00000000-0000-4000-8000-0000000000c1'`
		);
		await new Promise((r) => setTimeout(r, 5));
		await asUser(db, USER_A, () =>
			db.query(
				`update v2.clients set notes = 'x' where id = '00000000-0000-4000-8000-0000000000c1'`
			)
		);
		const after = await db.query<{ updated_at: Date }>(
			`select updated_at from v2.clients where id = '00000000-0000-4000-8000-0000000000c1'`
		);
		expect(new Date(after.rows[0]!.updated_at).getTime()).toBeGreaterThan(
			new Date(before.rows[0]!.updated_at).getTime()
		);
	});
});

describe('v2.import_rows (migration bulk import)', () => {
	let importDb: PGlite;
	let org: { organisationId: string; memberId: string };

	beforeAll(async () => {
		importDb = await createTestDb();
		org = await signUp(importDb, '00000000-0000-4000-8000-00000000001a', 'imp@example.ch');
	}, 60_000);

	afterAll(async () => {
		await importDb.close();
	});

	it('upserts finalized documents with lines despite the freeze, and is idempotent', async () => {
		const client = {
			id: '00000000-0000-4000-8000-0000000000c9',
			organisation_id: org.organisationId,
			type: 'company',
			name: 'Alt AG',
			postal_code: '8000',
			city: 'Zürich'
		};
		const pipeline = {
			id: '00000000-0000-4000-8000-0000000000d9',
			organisation_id: org.organisationId,
			client_id: client.id,
			title: 'Alt'
		};
		const document = {
			id: '00000000-0000-4000-8000-0000000000da',
			organisation_id: org.organisationId,
			pipeline_id: pipeline.id,
			type: 'invoice',
			status: 'paid',
			number: 'INV-2024-007',
			issue_date: '2024-05-01',
			vat_enabled: true,
			subtotal: 10000,
			vat_total: 770,
			total: 10770,
			vat_breakdown: [{ rate: 7.7, base: 10000, amount: 770 }],
			created_by: org.memberId,
			due_date: '2024-05-31',
			payment_terms_days: 30,
			finalized_at: '2024-05-01T10:00:00Z',
			sender_snapshot: { name: 'Alt' },
			client_snapshot: { name: 'Alt AG' },
			qr_reference_type: 'NON',
			qr_reference: 'legacy'
		};
		const line = {
			id: '00000000-0000-4000-8000-0000000000db',
			organisation_id: org.organisationId,
			document_id: document.id,
			position: 1,
			name: 'Arbeit',
			quantity: 1,
			unit: 'hour',
			unit_price: 10000,
			vat_rate: 7.7,
			line_total: 10000
		};

		const count = async (table: string, rows: unknown[]) =>
			(
				await importDb.query<{ import_rows: number }>('select v2.import_rows($1, $2)', [
					table,
					JSON.stringify(rows)
				])
			).rows[0]?.import_rows;
		expect(await count('clients', [client])).toBe(1);
		expect(await count('pipelines', [pipeline])).toBe(1);
		expect(await count('documents', [document])).toBe(1);
		expect(await count('document_lines', [line])).toBe(1);
		// second run updates instead of failing on the primary key, and the freeze stays bypassed
		expect(await count('documents', [{ ...document, notes: 'zweiter Lauf' }])).toBe(1);
		expect(await count('document_lines', [line])).toBe(1);
		const stored = await importDb.query<{ notes: string; vat_rate: number }>(
			'select d.notes, l.vat_rate from v2.documents d join v2.document_lines l on l.document_id = d.id where d.id = $1',
			[document.id]
		);
		expect({ ...stored.rows[0], vat_rate: Number(stored.rows[0]?.vat_rate) }).toEqual({
			notes: 'zweiter Lauf',
			vat_rate: 7.7
		});
	});

	it('is refused for the authenticated role and for unknown tables', async () => {
		await expect(
			asUser(importDb, '00000000-0000-4000-8000-00000000001a', () =>
				importDb.query('select v2.import_rows($1, $2)', ['clients', '[]'])
			)
		).rejects.toThrow(/permission denied|reserved/);
		await expect(
			importDb.query('select v2.import_rows($1, $2)', ['pg_shadow; drop', '[]'])
		).rejects.toThrow(/unknown table/);
	});
});

describe('v2.update_number_sequence', () => {
	let seqDb: PGlite;
	let own: { organisationId: string; memberId: string };

	beforeAll(async () => {
		seqDb = await createTestDb();
		own = await signUp(seqDb, '00000000-0000-4000-8000-00000000002a', 'seq@example.ch');
		await signUp(seqDb, '00000000-0000-4000-8000-00000000002b', 'other@example.ch');
	}, 60_000);

	afterAll(async () => {
		await seqDb.close();
	});

	it('lets members change prefix, pattern and yearly flag but never the counter', async () => {
		const seq = await seqDb.query<{ id: string }>(
			`select id from v2.number_sequences where organisation_id = $1 and document_type = 'invoice'`,
			[own.organisationId]
		);
		const id = seq.rows[0]!.id;
		await seqDb.query(`update v2.number_sequences set next_value = 42 where id = $1`, [id]);
		await asUser(seqDb, '00000000-0000-4000-8000-00000000002a', () =>
			seqDb.query(`select v2.update_number_sequence($1, $2, $3, $4)`, [
				id,
				'RE-',
				'{prefix}{year}-{n:4}',
				2026
			])
		);
		const after = await seqDb.query<{
			prefix: string;
			pattern: string;
			year: number;
			next_value: number;
		}>(`select prefix, pattern, year, next_value from v2.number_sequences where id = $1`, [id]);
		expect(after.rows[0]).toEqual({
			prefix: 'RE-',
			pattern: '{prefix}{year}-{n:4}',
			year: 2026,
			next_value: 42
		});
		await expect(
			asUser(seqDb, '00000000-0000-4000-8000-00000000002b', () =>
				seqDb.query(`select v2.update_number_sequence($1, $2, $3, $4)`, [
					id,
					'X-',
					'{prefix}{n:3}',
					null
				])
			)
		).rejects.toThrow(/not found/);
		await expect(
			asUser(seqDb, '00000000-0000-4000-8000-00000000002a', () =>
				seqDb.query(`select v2.update_number_sequence($1, $2, $3, $4)`, [
					id,
					'RE-',
					'{prefix}{n:3}',
					2026
				])
			)
		).rejects.toThrow(/check constraint/);
	});
});

describe('organisations.onboarding_completed_at', () => {
	const OLD_ORG = '00000000-0000-4000-8000-0000000000f1';
	const MIGRATION = '20261110100000';

	it('backfills every organisation that exists when the migration runs', async () => {
		const old = await createTestDb({ before: MIGRATION });
		try {
			await old.query(
				`insert into v2.organisations (id, name, email) values ($1, 'Alt', 'a@b.ch')`,
				[OLD_ORG]
			);
			await applyMigration(old, MIGRATION);
			const row = await old.query<{ onboarding_completed_at: Date | null }>(
				'select onboarding_completed_at from v2.organisations where id = $1',
				[OLD_ORG]
			);
			expect(row.rows[0]?.onboarding_completed_at).toBeInstanceOf(Date);
		} finally {
			await old.close();
		}
	}, 60_000);

	it('leaves the column null for organisations created afterwards', async () => {
		const fresh = await createTestDb();
		try {
			const signedUp = await signUp(fresh, USER_A, 'neu@example.ch');
			const row = await fresh.query<{ onboarding_completed_at: Date | null }>(
				'select onboarding_completed_at from v2.organisations where id = $1',
				[signedUp.organisationId]
			);
			expect(row.rows[0]?.onboarding_completed_at).toBeNull();
		} finally {
			await fresh.close();
		}
	}, 60_000);
});
