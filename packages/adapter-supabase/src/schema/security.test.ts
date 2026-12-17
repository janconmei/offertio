import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import { asUser, createTestDb, signUp } from './test-db';

/**
 * What a signed-in user could try through the data API directly, past the app. Each case is
 * a finding of the security review of 2026-12-16 (docs/decisions.md, 51).
 */
const OWNER = '00000000-0000-4000-8000-00000000000a';
const OTHER = '00000000-0000-4000-8000-00000000000b';
const MEMBER = '00000000-0000-4000-8000-00000000000c';
const YEAR = new Date().getFullYear();

let db: PGlite;
let own: { organisationId: string; memberId: string };
let other: { organisationId: string; memberId: string };
const MEMBER_ROW = '00000000-0000-4000-8000-0000000000c1';

const as = (user: string, sql: string, params: unknown[] = []) =>
	asUser(db, user, () => db.query<Record<string, unknown>>(sql, params));
const refused = (promise: Promise<unknown>, pattern: RegExp) =>
	expect(promise).rejects.toThrow(pattern);
const uuid = () => crypto.randomUUID();

async function client(user: string, org: string) {
	const id = uuid();
	await as(
		user,
		`insert into v2.clients (id, organisation_id, type, name, postal_code, city) values ($1, $2, 'company', 'K', '8000', 'Z')`,
		[id, org]
	);
	return id;
}

async function draft(user: string, scope: typeof own) {
	const [pipeline, document, line] = [uuid(), uuid(), uuid()];
	await as(
		user,
		`insert into v2.pipelines (id, organisation_id, client_id, title) values ($1, $2, $3, 'P')`,
		[pipeline, scope.organisationId, await client(user, scope.organisationId)]
	);
	await as(
		user,
		`insert into v2.documents (id, organisation_id, pipeline_id, type, status, issue_date, vat_enabled, created_by, due_date, payment_terms_days)
		 values ($1, $2, $3, 'invoice', 'draft', $5, false, $4, $5, 30)`,
		[document, scope.organisationId, pipeline, scope.memberId, `${YEAR}-03-01`]
	);
	await addLine(user, scope.organisationId, document, 1, line);
	return { pipeline, document, line };
}

const addLine = (user: string, org: string, document: string, position: number, id = uuid()) =>
	as(
		user,
		`insert into v2.document_lines (id, organisation_id, document_id, position, name, quantity, unit, vat_rate) values ($1, $2, $3, $4, 'L', 1, 'piece', 0)`,
		[id, org, document, position]
	);

async function finalized(user: string, scope: typeof own) {
	const made = await draft(user, scope);
	const { rows } = await as(
		user,
		`select number from v2.allocate_document_number($1, 'invoice', $2)`,
		[scope.organisationId, YEAR]
	);
	await as(
		user,
		`update v2.documents set status = 'sent', number = $2, finalized_at = now(), sender_snapshot = '{}', client_snapshot = '{}', qr_reference_type = 'NON' where id = $1`,
		[made.document, rows[0]!['number']]
	);
	return made;
}

beforeAll(async () => {
	db = await createTestDb();
	own = await signUp(db, OWNER, 'a@example.ch');
	other = await signUp(db, OTHER, 'b@example.ch');
	await signUp(db, MEMBER, 'c@example.ch');
	await as(
		OWNER,
		`insert into v2.members (id, organisation_id, user_id, role) values ($1, $2, $3, 'member')`,
		[MEMBER_ROW, own.organisationId, MEMBER]
	);
	await client(OWNER, own.organisationId);
}, 60_000);
afterAll(() => db.close());

describe('invitations', () => {
	it('give no access before they are accepted, and only the invited user accepts', async () => {
		expect(
			(
				await as(MEMBER, 'select 1 from v2.clients where organisation_id = $1', [
					own.organisationId
				])
			).rows
		).toHaveLength(0);
		expect(
			(await as(MEMBER, 'select 1 from v2.members where id = $1', [MEMBER_ROW])).rows
		).toHaveLength(1);
		await refused(
			as(OWNER, `update v2.members set accepted_at = '1970-01-01' where id = $1`, [MEMBER_ROW]),
			/only the invited user/
		);
		await as(MEMBER, 'update v2.members set accepted_at = now() where id = $1', [MEMBER_ROW]);
		expect(
			(
				await as(MEMBER, 'select 1 from v2.clients where organisation_id = $1', [
					own.organisationId
				])
			).rows
		).toHaveLength(1);
	});

	it('lets a member leave, but never the last owner', async () => {
		const row = uuid();
		await as(
			OWNER,
			`insert into v2.members (id, organisation_id, user_id, role) values ($1, $2, $3, 'owner')`,
			[row, own.organisationId, OTHER]
		);
		// The pending second owner does not count.
		await refused(
			as(OWNER, 'delete from v2.members where id = $1', [own.memberId]),
			/last owner cannot/
		);
		await as(OTHER, 'delete from v2.members where id = $1', [row]);
		expect((await db.query('select 1 from v2.members where id = $1', [row])).rows).toHaveLength(0);
	});
});

describe('roles', () => {
	it('keep plain members away from settings, plan and keys', async () => {
		await as(MEMBER, `update v2.organisations set name = 'Gekapert' where id = $1`, [
			own.organisationId
		]);
		const name = await db.query<{ name: string }>(
			'select name from v2.organisations where id = $1',
			[own.organisationId]
		);
		expect(name.rows[0]?.name).toBe('a@example.ch');
		await as(OWNER, `update v2.organisations set name = 'Studio' where id = $1`, [
			own.organisationId
		]);
		for (const user of [MEMBER, OWNER]) {
			await as(user, `update v2.subscriptions set tier = 'pro'`);
			await refused(
				as(
					user,
					`insert into v2.api_keys (id, organisation_id, member_id, name, key_hash, prefix) values ($1, $2, $3, 'x', repeat('a', 64), 'x')`,
					[uuid(), own.organisationId, own.memberId]
				),
				/row-level security/
			);
		}
		const tiers = await db.query<{ tier: string }>('select distinct tier from v2.subscriptions');
		expect(tiers.rows).toEqual([{ tier: 'free' }]);
	});
});

describe('the mail log', () => {
	it('cannot be emptied, edited or back-dated to reset the daily quota', async () => {
		const id = uuid();
		await as(
			OWNER,
			`insert into v2.email_log (id, organisation_id, kind, "to", subject, sent_at, sent_by, status) values ($1, $2, 'document', 'k@example.ch', 's', '2020-01-01', $3, 'sent')`,
			[id, own.organisationId, own.memberId]
		);
		await as(OWNER, `update v2.email_log set sent_at = '2020-01-01'`);
		await as(OWNER, 'delete from v2.email_log');
		const rows = await db.query(
			`select 1 from v2.email_log where id = $1 and sent_at > now() - interval '1 hour'`,
			[id]
		);
		expect(rows.rows).toHaveLength(1);
	});
});

describe('finalized documents', () => {
	it('cannot be deleted, inserted ready-made or given and robbed of lines', async () => {
		const final = await finalized(OWNER, own);
		const open = await draft(OWNER, own);
		const frozen = /finalized/;
		await refused(as(OWNER, 'delete from v2.documents where id = $1', [final.document]), frozen);
		await refused(as(OWNER, 'delete from v2.pipelines where id = $1', [final.pipeline]), frozen);
		await refused(
			as(OWNER, 'update v2.document_lines set document_id = $1, position = 9 where id = $2', [
				open.document,
				final.line
			]),
			frozen
		);
		await refused(
			as(OWNER, 'update v2.document_lines set document_id = $1, position = 9 where id = $2', [
				final.document,
				open.line
			]),
			frozen
		);
		await refused(addLine(OTHER, other.organisationId, final.document, 9), frozen);
		await refused(
			as(
				OWNER,
				`insert into v2.documents (id, organisation_id, pipeline_id, type, status, number, issue_date, vat_enabled, created_by, due_date, payment_terms_days, finalized_at, sender_snapshot, client_snapshot, qr_reference_type)
				 values ($1, $2, $3, 'invoice', 'sent', 'INV-1', '2026-03-01', false, $4, '2026-03-31', 30, now(), '{}', '{}', 'NON')`,
				[uuid(), own.organisationId, open.pipeline, own.memberId]
			),
			/starts as a draft/
		);
		// Drafts still go, with their lines.
		await as(OWNER, 'delete from v2.pipelines where id = $1', [open.pipeline]);
	});

	it('disappear with their organisation when the operator deletes it', async () => {
		const gone = await signUp(db, uuid(), 'weg@example.ch');
		const user = (
			await db.query<{ user_id: string }>('select user_id from v2.members where id = $1', [
				gone.memberId
			])
		).rows[0]!.user_id;
		await finalized(user, gone);
		await db.query('delete from v2.organisations where id = $1', [gone.organisationId]);
		expect(
			(
				await db.query('select 1 from v2.documents where organisation_id = $1', [
					gone.organisationId
				])
			).rows
		).toHaveLength(0);
	});
});

describe('numbers', () => {
	it('do not repeat after the year is turned back, nor run ahead', async () => {
		const sequence = (
			await as(
				OTHER,
				`select id from v2.number_sequences where organisation_id = $1 and document_type = 'invoice'`,
				[other.organisationId]
			)
		).rows[0]!['id'];
		await finalized(OTHER, other);
		const turn = (year: number | null) =>
			as(OTHER, `select v2.update_number_sequence($1, 'INV-', '{prefix}{year}-{n:3}', $2)`, [
				sequence,
				year
			]);
		await turn(null);
		await turn(2020);
		const next = await as(
			OTHER,
			`select number from v2.allocate_document_number($1, 'invoice', $2)`,
			[other.organisationId, YEAR]
		);
		expect(next.rows[0]?.['number']).toBe(`INV-${YEAR}-002`);
		await refused(
			as(OTHER, `select v2.allocate_document_number($1, 'invoice', 2200)`, [other.organisationId]),
			/too far ahead/
		);
	});
});

describe('references', () => {
	it('never point into another organisation', async () => {
		const mine = await draft(OWNER, own);
		const foreign = /foreign key/;
		await refused(addLine(OTHER, other.organisationId, mine.document, 2), foreign);
		await refused(
			as(
				OTHER,
				`insert into v2.pipelines (id, organisation_id, client_id, title) select $1, $2, client_id, 'x' from (select $3::uuid as client_id) c`,
				[uuid(), other.organisationId, await client(OWNER, own.organisationId)]
			),
			foreign
		);
	});

	it('are checked together with the organisation on every table', async () => {
		const single = await db.query(
			`select c.conname from pg_constraint c join pg_class p on p.oid = c.confrelid
			 where c.contype = 'f' and c.connamespace = 'v2'::regnamespace and p.relnamespace = 'v2'::regnamespace
				and p.relname <> 'organisations' and cardinality(c.conkey) = 1`
		);
		expect(single.rows).toEqual([]);
	});

	it('still clear only themselves when the target goes', async () => {
		const [project, expense] = [uuid(), uuid()];
		await as(
			OWNER,
			`insert into v2.projects (id, organisation_id, name, hourly_rate) values ($1, $2, 'P', 100)`,
			[project, own.organisationId]
		);
		await as(
			OWNER,
			`insert into v2.expenses (id, organisation_id, category, vendor, description, amount, date, project_id) values ($1, $2, 'office', 'V', 'D', 100, '2026-01-01', $3)`,
			[expense, own.organisationId, project]
		);
		await as(OWNER, 'delete from v2.projects where id = $1', [project]);
		const row = await db.query(
			'select organisation_id, project_id from v2.expenses where id = $1',
			[expense]
		);
		expect(row.rows[0]).toEqual({ organisation_id: own.organisationId, project_id: null });
	});
});

describe('stored files', () => {
	const put = (user: string, name: string) =>
		as(user, `insert into storage.objects (bucket_id, name) values ('files', $1)`, [name]);
	const names = async () =>
		(await db.query<{ name: string }>('select name from storage.objects order by name')).rows.map(
			(r) => r.name
		);

	it('stay in their folder, and frozen PDFs cannot be replaced or deleted', async () => {
		const pdf = `${own.organisationId}/document_pdf/1.pdf`;
		const logo = `${own.organisationId}/logo/1.png`;
		await put(OWNER, pdf);
		await put(OWNER, logo);
		await refused(put(OTHER, `${own.organisationId}/logo/2.png`), /row-level security/);
		// An object without an organisation in its name does not break anyone's listing.
		await db.query(
			`insert into storage.objects (bucket_id, name) values ('files', 'seltsam/x.png')`
		);
		expect((await as(OWNER, 'select name from storage.objects')).rows).toHaveLength(2);
		expect((await as(OTHER, 'select name from storage.objects')).rows).toHaveLength(0);
		await as(OWNER, `update storage.objects set name = name || '.alt'`);
		await as(OWNER, 'delete from storage.objects');
		expect(await names()).toEqual([pdf, 'seltsam/x.png'].sort());
	});

	it('keep the row of a frozen PDF as well', async () => {
		for (const kind of ['document_pdf', 'logo'])
			await as(
				OWNER,
				`insert into v2.files (id, organisation_id, kind, storage_path, mime, size_bytes, sha256) values ($1, $2, $3, $4, 'application/pdf', 1, repeat('a', 64))`,
				[uuid(), own.organisationId, kind, `${kind}/x`]
			);
		await as(OWNER, `update v2.files set storage_path = 'woanders'`);
		await as(OWNER, 'delete from v2.files');
		const rows = await db.query('select kind, storage_path from v2.files');
		expect(rows.rows).toEqual([{ kind: 'document_pdf', storage_path: 'document_pdf/x' }]);
	});
});

describe('functions', () => {
	it('are executable by signed-in users only', async () => {
		const open = await db.query(
			`select p.proname from pg_proc p where p.pronamespace = 'v2'::regnamespace
			 and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
				where a.grantee = 0 and a.privilege_type = 'EXECUTE')`
		);
		expect(open.rows).toEqual([]);
	});
});
