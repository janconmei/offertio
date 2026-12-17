-- Offertio v2 schema. Lives in schema "v2" next to the old tables (same project, same
-- auth.users). Source of truth for shapes: docs/datenmodell.md; decisions in
-- docs/decisions.md. Business rules live in packages/core; this file enforces the
-- invariants that must hold even if code is bypassed (Invarianten 1, 2, 3).

create schema if not exists v2;

-- ---------------------------------------------------------------- enums

create type v2.member_role as enum ('owner', 'admin', 'member');
create type v2.iban_kind as enum ('iban', 'qr_iban');
create type v2.vat_method as enum ('effective', 'net_tax_rate');
create type v2.vat_accounting_basis as enum ('agreed', 'received');
create type v2.sender_name_format as enum ('company', 'company_and_name', 'name');
create type v2.language as enum ('de', 'fr', 'it', 'en');
create type v2.document_type as enum ('offer', 'invoice', 'delivery_note', 'credit_note');
create type v2.pipeline_status as enum ('draft', 'in_progress', 'completed', 'needs_attention');
create type v2.client_type as enum ('individual', 'company');
create type v2.unit as enum ('piece', 'hour', 'day', 'flat', 'km', 'm2', 'm3', 'kg');
create type v2.catalog_item_type as enum ('product', 'service');
create type v2.qr_reference_type as enum ('QRR', 'SCOR', 'NON');
create type v2.payment_method as enum ('bank', 'cash', 'twint', 'other');
create type v2.expense_category as enum ('office', 'travel', 'equipment', 'software', 'marketing', 'insurance', 'tax', 'other');
create type v2.recurrence_interval as enum ('weekly', 'monthly', 'quarterly', 'yearly');
create type v2.file_kind as enum ('logo', 'receipt', 'document_pdf', 'reminder_pdf', 'receipt_pdf');
create type v2.email_kind as enum ('document', 'reminder', 'receipt');
create type v2.email_status as enum ('sent', 'delivered', 'bounced');
create type v2.activity_type as enum ('system', 'note', 'call', 'meeting');
create type v2.follow_up_status as enum ('pending', 'done', 'skipped');
create type v2.text_template_kind as enum ('intro', 'terms', 'reminder_1', 'reminder_2', 'reminder_3', 'email_document', 'email_reminder', 'email_receipt');
create type v2.subscription_tier as enum ('free', 'pro');
create type v2.subscription_status as enum ('active', 'trialing', 'past_due', 'canceled');

-- ---------------------------------------------------------------- helpers

create or replace function v2.set_updated_at()
returns trigger
language plpgsql
as $$
begin
	new.updated_at := now();
	return new;
end;
$$;

-- Migrations and repairs may set `select set_config('v2.bypass_freeze', 'on', true)`
-- inside their transaction to insert already-finalized documents with their lines.
create or replace function v2.freeze_bypassed()
returns boolean
language sql
stable
as $$
	select coalesce(current_setting('v2.bypass_freeze', true), 'off') = 'on';
$$;

-- ---------------------------------------------------------------- tenant

create table v2.organisations (
	id uuid primary key,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	name text not null,
	street text not null default '',
	postal_code text not null default '',
	city text not null default '',
	country text not null default 'CH' check (country ~ '^[A-Z]{2}$'),
	email text not null,
	phone text,
	website text,
	iban text check (iban is null or iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
	iban_kind v2.iban_kind check ((iban is null) = (iban_kind is null)),
	logo_file_id uuid,
	vat_liable boolean not null default false,
	vat_number text,
	vat_method v2.vat_method,
	net_tax_rates numeric(5,2)[] check (net_tax_rates is null or cardinality(net_tax_rates) between 1 and 2),
	vat_accounting_basis v2.vat_accounting_basis,
	default_vat_rate numeric(4,2) not null default 8.1 check (default_vat_rate in (8.1, 3.8, 2.6, 0)),
	default_payment_terms_days integer not null default 30 check (default_payment_terms_days between 0 and 365),
	round_total_to_5 boolean not null default true,
	language v2.language not null default 'de',
	currency text not null default 'CHF' check (currency = 'CHF'),
	pdf_sender_name_format v2.sender_name_format not null default 'company',
	pdf_qr_creditor_format v2.sender_name_format not null default 'company',
	check (not vat_liable or (vat_number is not null and vat_method is not null)),
	check (vat_method is distinct from 'net_tax_rate' or net_tax_rates is not null)
);

create table v2.members (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	user_id uuid not null references auth.users(id) on delete cascade,
	role v2.member_role not null default 'owner',
	first_name text,
	last_name text,
	invited_at timestamptz,
	accepted_at timestamptz,
	unique (organisation_id, user_id)
);
create index members_user_id_idx on v2.members(user_id);

-- Invariante 3: every policy goes through this. SECURITY DEFINER so it can read
-- members under RLS; STABLE so Postgres caches it per statement.
create or replace function v2.is_member(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = v2, pg_temp
as $$
	select exists (
		select 1 from v2.members m
		where m.organisation_id = p_organisation_id and m.user_id = auth.uid()
	);
$$;

create table v2.number_sequences (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	document_type v2.document_type not null,
	prefix text not null default '',
	pattern text not null default '{prefix}{year}-{n:3}',
	year integer check (year is null or year between 2000 and 2200),
	next_value integer not null default 1 check (next_value >= 1),
	unique (organisation_id, document_type),
	check (year is null or pattern like '%{year}%')
);

create table v2.text_templates (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	kind v2.text_template_kind not null,
	language v2.language not null default 'de',
	name text,
	body text not null,
	unique (organisation_id, kind, language)
);

-- ---------------------------------------------------------------- master data

create table v2.files (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	kind v2.file_kind not null,
	storage_path text not null,
	mime text not null,
	size_bytes bigint not null default 0 check (size_bytes >= 0),
	sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$')
);
create index files_organisation_idx on v2.files(organisation_id);
alter table v2.organisations add constraint organisations_logo_file_fk foreign key (logo_file_id) references v2.files(id) on delete set null;

create table v2.clients (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	type v2.client_type not null,
	name text not null,
	company_name text,
	first_name text,
	last_name text,
	street text,
	postal_code text not null,
	city text not null,
	country text not null default 'CH' check (country ~ '^[A-Z]{2}$'),
	email text,
	phone text,
	website text,
	vat_number text,
	notes text,
	tags text[] not null default '{}',
	language v2.language,
	default_hourly_rate bigint check (default_hourly_rate is null or default_hourly_rate >= 0),
	default_payment_terms_days integer check (default_payment_terms_days is null or default_payment_terms_days between 0 and 365),
	default_discount_pct numeric(5,2) check (default_discount_pct is null or default_discount_pct between 0 and 100),
	default_discount_name text
);
create index clients_organisation_idx on v2.clients(organisation_id) where deleted_at is null;

create table v2.contact_persons (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	client_id uuid not null references v2.clients(id) on delete cascade,
	first_name text not null,
	last_name text not null,
	role text,
	email text,
	phone text,
	is_primary boolean not null default false
);
create index contact_persons_client_idx on v2.contact_persons(client_id);
-- at most one primary contact per client
create unique index contact_persons_one_primary on v2.contact_persons(client_id) where is_primary;

create table v2.catalog_items (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	name text not null,
	description text,
	type v2.catalog_item_type not null,
	unit v2.unit not null,
	unit_price bigint not null check (unit_price >= 0),
	vat_rate numeric(4,2) not null check (vat_rate in (8.1, 3.8, 2.6, 0)),
	sku text,
	is_active boolean not null default true
);
create index catalog_items_organisation_idx on v2.catalog_items(organisation_id) where deleted_at is null;

-- ---------------------------------------------------------------- time

create table v2.projects (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	client_id uuid references v2.clients(id) on delete set null,
	name text not null,
	description text,
	hourly_rate bigint not null check (hourly_rate >= 0),
	budget_hours numeric(10,2) check (budget_hours is null or budget_hours > 0),
	is_active boolean not null default true,
	color text check (color is null or color ~ '^#[0-9a-fA-F]{6}$')
);
create index projects_organisation_idx on v2.projects(organisation_id) where deleted_at is null;

create table v2.tasks (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	project_id uuid not null references v2.projects(id) on delete cascade,
	name text not null,
	description text,
	is_completed boolean not null default false
);
create index tasks_project_idx on v2.tasks(project_id);

-- ---------------------------------------------------------------- documents

create table v2.pipelines (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	client_id uuid not null references v2.clients(id) on delete restrict,
	title text not null,
	project_id uuid references v2.projects(id) on delete set null,
	status v2.pipeline_status not null default 'draft',
	archived_at timestamptz
);
create index pipelines_organisation_idx on v2.pipelines(organisation_id) where deleted_at is null;
create index pipelines_client_idx on v2.pipelines(client_id);

create table v2.documents (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	pipeline_id uuid not null references v2.pipelines(id) on delete cascade,
	type v2.document_type not null,
	status text not null,
	number text,
	issue_date date not null,
	language v2.language not null default 'de',
	currency text not null default 'CHF' check (currency = 'CHF'),
	intro text,
	notes text,
	terms text,
	discount_pct numeric(5,2) check (discount_pct is null or discount_pct between 0 and 100),
	discount_name text,
	vat_enabled boolean not null,
	subtotal bigint not null default 0,
	discount_amount bigint not null default 0,
	vat_total bigint not null default 0,
	rounding_amount bigint not null default 0,
	total bigint not null default 0,
	vat_breakdown jsonb not null default '[]'::jsonb,
	source_document_id uuid references v2.documents(id) on delete set null,
	sender_snapshot jsonb,
	client_snapshot jsonb,
	finalized_at timestamptz,
	sent_at timestamptz,
	pdf_file_id uuid references v2.files(id) on delete set null,
	created_by uuid not null references v2.members(id) on delete restrict,
	-- offer
	valid_until date,
	accepted_at timestamptz,
	rejected_at timestamptz,
	-- invoice
	due_date date,
	payment_terms_days integer check (payment_terms_days is null or payment_terms_days between 0 and 365),
	qr_reference_type v2.qr_reference_type,
	qr_reference text,
	-- delivery note
	delivery_date date,
	delivery_address jsonb,
	delivered_at timestamptz,
	-- credit note
	corrects_document_id uuid references v2.documents(id) on delete restrict,
	-- status values per type (docs/datenmodell.md, "Status je Typ"); overdue is never stored
	check (
		(type = 'offer' and status in ('draft', 'sent', 'accepted', 'rejected', 'expired', 'cancelled')) or
		(type = 'invoice' and status in ('draft', 'sent', 'partially_paid', 'paid', 'cancelled')) or
		(type = 'delivery_note' and status in ('draft', 'delivered')) or
		(type = 'credit_note' and status in ('draft', 'issued'))
	),
	-- Invariante 1 and 2: finalized <=> numbered <=> not draft; finalized documents carry snapshots
	check ((finalized_at is null) = (number is null)),
	-- Finalized documents are never drafts; unfinalized ones are drafts or cancelled drafts.
	check (status <> 'draft' or finalized_at is null),
	check (finalized_at is not null or status in ('draft', 'cancelled')),
	check (finalized_at is null or (sender_snapshot is not null and client_snapshot is not null)),
	-- per type required fields
	check (type <> 'offer' or valid_until is not null),
	check (type <> 'invoice' or (due_date is not null and payment_terms_days is not null)),
	check (type <> 'invoice' or finalized_at is null or qr_reference_type is not null),
	check (type <> 'delivery_note' or delivery_date is not null),
	check (type <> 'credit_note' or corrects_document_id is not null)
);
create index documents_pipeline_idx on v2.documents(pipeline_id);
create index documents_organisation_idx on v2.documents(organisation_id) where deleted_at is null;
-- Invariante 2: a number is issued once per organisation and type
create unique index documents_number_unique on v2.documents(organisation_id, type, number) where number is not null;
-- sweep for expiring offers
create index documents_sent_offers_idx on v2.documents(organisation_id, valid_until) where type = 'offer' and status = 'sent' and deleted_at is null;

create table v2.document_lines (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	document_id uuid not null references v2.documents(id) on delete cascade,
	position integer not null check (position >= 1),
	name text not null,
	description text,
	quantity numeric(12,2) not null,
	unit v2.unit not null,
	unit_price bigint,
	discount_pct numeric(5,2) check (discount_pct is null or discount_pct between 0 and 100),
	vat_rate numeric(4,2) not null check (vat_rate in (8.1, 3.8, 2.6, 0, 7.7, 3.7, 2.5)),
	line_total bigint not null default 0,
	catalog_item_id uuid references v2.catalog_items(id) on delete set null,
	project_id uuid references v2.projects(id) on delete set null,
	unique (document_id, position)
);
create index document_lines_document_idx on v2.document_lines(document_id);

create table v2.payments (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	document_id uuid not null references v2.documents(id) on delete cascade,
	amount bigint not null check (amount > 0),
	paid_on date not null,
	method v2.payment_method,
	reference text,
	note text,
	receipt_file_id uuid references v2.files(id) on delete set null,
	created_by uuid not null references v2.members(id) on delete restrict
);
create index payments_document_idx on v2.payments(document_id) where deleted_at is null;

create table v2.reminders (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	document_id uuid not null references v2.documents(id) on delete cascade,
	level smallint not null check (level between 1 and 3),
	issued_on date not null,
	due_on date not null,
	fee bigint check (fee is null or fee >= 0),
	text text not null,
	pdf_file_id uuid references v2.files(id) on delete set null,
	sent_at timestamptz,
	created_by uuid not null references v2.members(id) on delete restrict,
	unique (document_id, level)
);

-- ---------------------------------------------------------------- time entries, timers, expenses

create table v2.time_entries (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	project_id uuid not null references v2.projects(id) on delete cascade,
	task_id uuid references v2.tasks(id) on delete set null,
	member_id uuid not null references v2.members(id) on delete restrict,
	date date not null,
	start_time time,
	end_time time,
	duration_minutes integer not null check (duration_minutes between 1 and 1440),
	description text,
	is_billable boolean not null default true,
	document_line_id uuid references v2.document_lines(id) on delete set null
);
create index time_entries_project_idx on v2.time_entries(project_id) where deleted_at is null;
create index time_entries_line_idx on v2.time_entries(document_line_id) where document_line_id is not null;

create table v2.timers (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	member_id uuid not null references v2.members(id) on delete cascade,
	project_id uuid not null references v2.projects(id) on delete cascade,
	task_id uuid references v2.tasks(id) on delete set null,
	description text,
	started_at timestamptz not null,
	unique (member_id)
);

create table v2.expenses (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	deleted_at timestamptz,
	category v2.expense_category not null,
	vendor text not null,
	description text not null,
	amount bigint not null check (amount > 0),
	vat_amount bigint check (vat_amount is null or vat_amount >= 0),
	date date not null,
	receipt_file_id uuid references v2.files(id) on delete set null,
	project_id uuid references v2.projects(id) on delete set null,
	is_recurring boolean not null default false,
	is_paused boolean not null default false,
	recurrence_interval v2.recurrence_interval,
	recurrence_end_date date,
	parent_expense_id uuid references v2.expenses(id) on delete set null,
	check (not is_recurring or recurrence_interval is not null),
	check (not is_recurring or parent_expense_id is null)
);
create index expenses_organisation_idx on v2.expenses(organisation_id) where deleted_at is null;
create index expenses_parent_idx on v2.expenses(parent_expense_id) where parent_expense_id is not null;
-- One copy per template and date, however many requests run the sweep at once.
create unique index expenses_parent_date_unique on v2.expenses(parent_expense_id, date) where parent_expense_id is not null;

-- ---------------------------------------------------------------- cross-cutting

create table v2.email_log (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	kind v2.email_kind not null,
	"to" text not null,
	subject text not null,
	sent_at timestamptz not null,
	sent_by uuid not null references v2.members(id) on delete restrict,
	document_id uuid references v2.documents(id) on delete set null,
	reminder_id uuid references v2.reminders(id) on delete set null,
	provider_message_id text,
	status v2.email_status not null default 'sent'
);
create index email_log_document_idx on v2.email_log(document_id);

create table v2.activities (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	client_id uuid not null references v2.clients(id) on delete cascade,
	type v2.activity_type not null,
	content text not null,
	occurred_at timestamptz not null,
	document_id uuid references v2.documents(id) on delete set null,
	created_by uuid references v2.members(id) on delete set null
);
create index activities_client_idx on v2.activities(client_id, occurred_at desc);

create table v2.follow_ups (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	client_id uuid not null references v2.clients(id) on delete cascade,
	due_on date not null,
	description text not null,
	status v2.follow_up_status not null default 'pending',
	document_id uuid references v2.documents(id) on delete set null
);
create index follow_ups_organisation_due_idx on v2.follow_ups(organisation_id, due_on) where status = 'pending';

create table v2.api_keys (
	id uuid primary key,
	organisation_id uuid not null references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	member_id uuid not null references v2.members(id) on delete cascade,
	name text not null,
	key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
	prefix text not null,
	scopes text[] not null default '{}',
	last_used_at timestamptz,
	revoked_at timestamptz
);

create table v2.subscriptions (
	id uuid primary key,
	organisation_id uuid not null unique references v2.organisations(id) on delete cascade,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	tier v2.subscription_tier not null default 'free',
	status v2.subscription_status not null default 'active',
	stripe_customer_id text,
	stripe_subscription_id text,
	current_period_end timestamptz
);

-- ---------------------------------------------------------------- updated_at triggers

do $$
declare t text;
begin
	foreach t in array array[
		'organisations','members','number_sequences','text_templates','files','clients','contact_persons',
		'catalog_items','projects','tasks','pipelines','documents','document_lines','payments','reminders',
		'time_entries','timers','expenses','email_log','activities','follow_ups','api_keys','subscriptions'
	] loop
		execute format('create trigger %I_set_updated_at before update on v2.%I for each row execute function v2.set_updated_at()', t, t);
	end loop;
end $$;

-- ---------------------------------------------------------------- Invariante 1: freeze finalized documents

create or replace function v2.guard_document_freeze()
returns trigger
language plpgsql
as $$
begin
	if v2.freeze_bypassed() then
		return new;
	end if;
	if old.finalized_at is null then
		return new;
	end if;
	if new.finalized_at is distinct from old.finalized_at
		or new.number is distinct from old.number
		or new.type is distinct from old.type
		or new.pipeline_id is distinct from old.pipeline_id
		or new.issue_date is distinct from old.issue_date
		or new.language is distinct from old.language
		or new.currency is distinct from old.currency
		or new.intro is distinct from old.intro
		or new.notes is distinct from old.notes
		or new.terms is distinct from old.terms
		or new.discount_pct is distinct from old.discount_pct
		or new.discount_name is distinct from old.discount_name
		or new.vat_enabled is distinct from old.vat_enabled
		or new.subtotal is distinct from old.subtotal
		or new.discount_amount is distinct from old.discount_amount
		or new.vat_total is distinct from old.vat_total
		or new.rounding_amount is distinct from old.rounding_amount
		or new.total is distinct from old.total
		or new.vat_breakdown is distinct from old.vat_breakdown
		or new.sender_snapshot is distinct from old.sender_snapshot
		or new.client_snapshot is distinct from old.client_snapshot
		or new.valid_until is distinct from old.valid_until
		or new.due_date is distinct from old.due_date
		or new.payment_terms_days is distinct from old.payment_terms_days
		or new.qr_reference_type is distinct from old.qr_reference_type
		or new.qr_reference is distinct from old.qr_reference
		or new.delivery_date is distinct from old.delivery_date
		or new.delivery_address is distinct from old.delivery_address
		or new.corrects_document_id is distinct from old.corrects_document_id
		or (old.pdf_file_id is not null and new.pdf_file_id is distinct from old.pdf_file_id)
	then
		raise exception 'document % is finalized and cannot be changed', old.id
			using errcode = 'check_violation', hint = 'Only status, timestamps, pdf_file_id (once) and deleted_at may change.';
	end if;
	return new;
end;
$$;

create trigger documents_freeze before update on v2.documents
	for each row execute function v2.guard_document_freeze();

create or replace function v2.guard_line_freeze()
returns trigger
language plpgsql
as $$
declare
	v_document_id uuid := coalesce(new.document_id, old.document_id);
	v_finalized timestamptz;
begin
	if v2.freeze_bypassed() then
		return coalesce(new, old);
	end if;
	select finalized_at into v_finalized from v2.documents where id = v_document_id;
	if v_finalized is not null then
		raise exception 'lines of finalized document % cannot be changed', v_document_id
			using errcode = 'check_violation';
	end if;
	return coalesce(new, old);
end;
$$;

create trigger document_lines_freeze before insert or update or delete on v2.document_lines
	for each row execute function v2.guard_line_freeze();

-- ---------------------------------------------------------------- Invariante 2: number allocation under lock

-- Formats pattern tokens {prefix}, {year}, {n:<width>} like packages/core/src/entities/numbering.ts.
create or replace function v2.format_document_number(p_pattern text, p_prefix text, p_year integer, p_value integer)
returns text
language plpgsql
immutable
as $$
declare
	v_width integer;
	v_result text := p_pattern;
	v_match text[];
begin
	v_result := replace(v_result, '{prefix}', p_prefix);
	v_result := replace(v_result, '{year}', p_year::text);
	v_match := regexp_match(v_result, '\{n(?::(\d))?\}');
	if v_match is null then
		raise exception 'number pattern % has no {n} token', p_pattern;
	end if;
	v_width := coalesce(v_match[1]::integer, 1);
	v_result := regexp_replace(v_result, '\{n(?::\d)?\}', lpad(p_value::text, v_width, '0'));
	return v_result;
end;
$$;

-- Takes the next number for a type. Row lock on the sequence serialises concurrent
-- finalizations. Yearly sequences only move forward (docs/decisions.md, 7).
create or replace function v2.allocate_document_number(p_organisation_id uuid, p_type v2.document_type, p_issue_year integer)
returns table (number text, value integer)
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_seq v2.number_sequences%rowtype;
	v_value integer;
begin
	if not v2.is_member(p_organisation_id) then
		raise exception 'not a member of organisation %', p_organisation_id using errcode = 'insufficient_privilege';
	end if;
	select * into v_seq from v2.number_sequences
		where organisation_id = p_organisation_id and document_type = p_type
		for update;
	if not found then
		raise exception 'no number sequence for % in organisation %', p_type, p_organisation_id using errcode = 'no_data_found';
	end if;
	if v_seq.year is not null and p_issue_year < v_seq.year then
		raise exception 'issue year % lies before the sequence year %', p_issue_year, v_seq.year using errcode = 'check_violation';
	end if;
	if v_seq.year is not null and p_issue_year > v_seq.year then
		v_value := 1;
	else
		v_value := v_seq.next_value;
	end if;
	update v2.number_sequences
		set next_value = v_value + 1,
		    year = case when v_seq.year is null then null else p_issue_year end
		where id = v_seq.id;
	number := v2.format_document_number(v_seq.pattern, v_seq.prefix, p_issue_year, v_value);
	value := v_value;
	return next;
end;
$$;

-- ---------------------------------------------------------------- signup: organisation + owner

-- Datenmodell: an organisation with the user as owner exists from day one. The name
-- and address are completed in onboarding; number sequences and the free tier are seeded.
create or replace function v2.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_org_id uuid := gen_random_uuid();
	v_member_id uuid := gen_random_uuid();
	v_name text := coalesce(nullif(new.raw_user_meta_data->>'company_name', ''), nullif(new.raw_user_meta_data->>'full_name', ''), new.email, 'Meine Organisation');
begin
	insert into v2.organisations (id, name, email) values (v_org_id, v_name, coalesce(new.email, ''));
	insert into v2.members (id, organisation_id, user_id, role, accepted_at)
		values (v_member_id, v_org_id, new.id, 'owner', now());
	insert into v2.number_sequences (id, organisation_id, document_type, prefix) values
		(gen_random_uuid(), v_org_id, 'offer', 'OFF-'),
		(gen_random_uuid(), v_org_id, 'invoice', 'INV-'),
		(gen_random_uuid(), v_org_id, 'delivery_note', 'DN-'),
		(gen_random_uuid(), v_org_id, 'credit_note', 'CN-');
	insert into v2.subscriptions (id, organisation_id) values (gen_random_uuid(), v_org_id);
	return new;
end;
$$;

create trigger v2_on_auth_user_created after insert on auth.users
	for each row execute function v2.handle_new_user();

-- ---------------------------------------------------------------- RLS (Invariante 3)

do $$
declare t text;
begin
	foreach t in array array[
		'members','number_sequences','text_templates','files','clients','contact_persons',
		'catalog_items','projects','tasks','pipelines','documents','document_lines','payments','reminders',
		'time_entries','timers','expenses','email_log','activities','follow_ups','api_keys','subscriptions'
	] loop
		execute format('alter table v2.%I enable row level security', t);
		execute format('create policy %I_member_select on v2.%I for select using (v2.is_member(organisation_id))', t, t);
		execute format('create policy %I_member_insert on v2.%I for insert with check (v2.is_member(organisation_id))', t, t);
		execute format('create policy %I_member_update on v2.%I for update using (v2.is_member(organisation_id)) with check (v2.is_member(organisation_id))', t, t);
		execute format('create policy %I_member_delete on v2.%I for delete using (v2.is_member(organisation_id))', t, t);
	end loop;
end $$;

alter table v2.organisations enable row level security;
create policy organisations_member_select on v2.organisations for select using (v2.is_member(id));
create policy organisations_member_update on v2.organisations for update using (v2.is_member(id)) with check (v2.is_member(id));
-- organisations are created by the signup trigger (security definer), never by clients

-- number_sequences change only through allocate_document_number
drop policy number_sequences_member_insert on v2.number_sequences;
drop policy number_sequences_member_update on v2.number_sequences;
drop policy number_sequences_member_delete on v2.number_sequences;

-- members: everyone in the organisation reads the list; only owners add or remove
-- members or change roles. Members edit their own names. A member must never be
-- able to promote themselves or to attach a foreign user to the organisation.
create or replace function v2.is_owner(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = v2, pg_temp
as $$
	select exists (
		select 1 from v2.members m
		where m.organisation_id = p_organisation_id and m.user_id = auth.uid() and m.role = 'owner'
	);
$$;

drop policy members_member_insert on v2.members;
drop policy members_member_update on v2.members;
drop policy members_member_delete on v2.members;
create policy members_owner_insert on v2.members for insert with check (v2.is_owner(organisation_id));
create policy members_self_or_owner_update on v2.members for update
	using (v2.is_owner(organisation_id) or user_id = auth.uid())
	with check (v2.is_owner(organisation_id) or user_id = auth.uid());
create policy members_owner_delete on v2.members for delete using (v2.is_owner(organisation_id));

create or replace function v2.guard_member_changes()
returns trigger
language plpgsql
as $$
begin
	if v2.freeze_bypassed() then
		return new;
	end if;
	if new.organisation_id <> old.organisation_id or new.user_id <> old.user_id then
		raise exception 'members cannot move between organisations or users' using errcode = 'insufficient_privilege';
	end if;
	if new.role is distinct from old.role and not v2.is_owner(old.organisation_id) then
		raise exception 'only owners change roles' using errcode = 'insufficient_privilege';
	end if;
	return new;
end;
$$;

create trigger members_guard before update on v2.members
	for each row execute function v2.guard_member_changes();

-- ---------------------------------------------------------------- grants

grant usage on schema v2 to authenticated, service_role;
grant select, insert, update, delete on all tables in schema v2 to authenticated, service_role;
grant execute on all functions in schema v2 to authenticated, service_role;
revoke insert, update, delete on v2.number_sequences from authenticated;
alter default privileges in schema v2 grant select, insert, update, delete on tables to authenticated, service_role;
alter default privileges in schema v2 grant execute on functions to authenticated, service_role;
