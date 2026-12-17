-- Findings of the security review before publishing the source (docs/decisions.md, 51).
-- The app never did any of this; these rules hold when someone talks to the data API
-- directly with their own session.

-- 1. A pending invitation gives no access, and only the invited user can accept it.

create or replace function v2.is_member(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = v2, pg_temp
as $$
	select exists (
		select 1 from v2.members m
		where m.organisation_id = p_organisation_id
			and m.user_id = auth.uid()
			and m.accepted_at is not null
	);
$$;

create or replace function v2.is_owner(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = v2, pg_temp
as $$
	select exists (
		select 1 from v2.members m
		where m.organisation_id = p_organisation_id
			and m.user_id = auth.uid()
			and m.accepted_at is not null
			and m.role = 'owner'
	);
$$;

create or replace function v2.is_admin(p_organisation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = v2, pg_temp
as $$
	select exists (
		select 1 from v2.members m
		where m.organisation_id = p_organisation_id
			and m.user_id = auth.uid()
			and m.accepted_at is not null
			and m.role in ('owner', 'admin')
	);
$$;

-- The invited user sees the invitation itself and may decline it or leave again.
drop policy members_member_select on v2.members;
create policy members_member_select on v2.members for select
	using (v2.is_member(organisation_id) or user_id = auth.uid());
create policy members_self_delete on v2.members for delete using (user_id = auth.uid());

create or replace function v2.guard_member_changes()
returns trigger
language plpgsql
as $$
declare
	v_other_owners integer;
begin
	if v2.freeze_bypassed() then
		return coalesce(new, old);
	end if;
	if tg_op = 'UPDATE' then
		if new.id <> old.id or new.organisation_id <> old.organisation_id or new.user_id <> old.user_id then
			raise exception 'members cannot move between organisations or users' using errcode = 'insufficient_privilege';
		end if;
		if new.role is distinct from old.role and not v2.is_owner(old.organisation_id) then
			raise exception 'only owners change roles' using errcode = 'insufficient_privilege';
		end if;
		if new.accepted_at is distinct from old.accepted_at and auth.uid() is distinct from old.user_id then
			raise exception 'only the invited user accepts an invitation' using errcode = 'insufficient_privilege';
		end if;
	end if;
	if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
		-- Organisation already gone: this is the cascade of its deletion.
		if tg_op = 'DELETE' and not exists (select 1 from v2.organisations o where o.id = old.organisation_id) then
			return old;
		end if;
		-- An invited owner who never accepted does not count.
		select count(*) into v_other_owners from v2.members m
			where m.organisation_id = old.organisation_id and m.role = 'owner'
				and m.accepted_at is not null and m.id <> old.id;
		if v_other_owners = 0 and old.accepted_at is not null then
			raise exception 'the last owner cannot be removed or demoted' using errcode = 'check_violation';
		end if;
	end if;
	return coalesce(new, old);
end;
$$;

-- 2. Roles hold in the database too, not only in packages/core.

drop policy organisations_member_update on v2.organisations;
create policy organisations_admin_update on v2.organisations for update
	using (v2.is_admin(id)) with check (v2.is_admin(id));

-- Unused by the app so far; readable, but written by the service role only.
do $$
declare t text;
begin
	foreach t in array array['api_keys', 'subscriptions'] loop
		execute format('drop policy %I_member_insert on v2.%I', t, t);
		execute format('drop policy %I_member_update on v2.%I', t, t);
		execute format('drop policy %I_member_delete on v2.%I', t, t);
	end loop;
end $$;

-- 3. The mail log is what the daily quota counts, so nobody edits or back-dates it.

drop policy email_log_member_update on v2.email_log;
drop policy email_log_member_delete on v2.email_log;

create or replace function v2.stamp_email_log()
returns trigger
language plpgsql
as $$
begin
	if not v2.freeze_bypassed() then
		new.sent_at := now();
		new.created_at := now();
	end if;
	return new;
end;
$$;
create trigger email_log_stamp before insert on v2.email_log
	for each row execute function v2.stamp_email_log();

-- 4. Finalized documents stay: no deleting, no inserting a ready-made one, and no moving
--    lines in or out. Definer, so that another organisation's document is seen as well.

create or replace function v2.guard_document_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
begin
	if v2.freeze_bypassed() then
		return coalesce(new, old);
	end if;
	if tg_op = 'INSERT' then
		if new.finalized_at is not null or new.number is not null then
			raise exception 'a document starts as a draft' using errcode = 'check_violation';
		end if;
		return new;
	end if;
	if old.finalized_at is not null
		-- Organisation already gone: this is the cascade of its deletion.
		and exists (select 1 from v2.organisations o where o.id = old.organisation_id) then
		raise exception 'document % is finalized and cannot be deleted', old.id using errcode = 'check_violation';
	end if;
	return old;
end;
$$;
create trigger documents_lifecycle before insert or delete on v2.documents
	for each row execute function v2.guard_document_lifecycle();

create or replace function v2.guard_line_freeze()
returns trigger
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_finalized uuid;
begin
	if v2.freeze_bypassed() then
		return coalesce(new, old);
	end if;
	select d.id into v_finalized from v2.documents d
		join v2.organisations o on o.id = d.organisation_id
		where d.finalized_at is not null
			and (d.id = new.document_id or d.id = old.document_id)
		limit 1;
	if v_finalized is not null then
		raise exception 'lines of finalized document % cannot be changed', v_finalized
			using errcode = 'check_violation';
	end if;
	return coalesce(new, old);
end;
$$;

-- 5. Numbers never repeat and never run ahead.

create or replace function v2.update_number_sequence(p_sequence_id uuid, p_prefix text, p_pattern text, p_year integer)
returns void
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_seq v2.number_sequences%rowtype;
	v_last_year integer;
begin
	select * into v_seq from v2.number_sequences where id = p_sequence_id for update;
	if v_seq.id is null or not v2.is_member(v_seq.organisation_id) then
		raise exception 'number sequence not found' using errcode = 'no_data_found';
	end if;
	-- A yearly sequence that went back a year would start again at 1 and repeat numbers.
	select max(extract(year from d.issue_date))::integer into v_last_year from v2.documents d
		where d.organisation_id = v_seq.organisation_id and d.type = v_seq.document_type
			and d.finalized_at is not null;
	update v2.number_sequences
		set prefix = p_prefix, pattern = p_pattern,
			year = case when p_year is null then null else greatest(p_year, v_seq.year, v_last_year) end
		where id = p_sequence_id;
end;
$$;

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
	-- One number dated far ahead would block every number until then.
	if p_issue_year > extract(year from now()) + 1 then
		raise exception 'issue year % is too far ahead', p_issue_year using errcode = 'check_violation';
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

-- 6. Every reference stays inside its organisation: each single-column foreign key becomes
--    (organisation_id, column). Fails, and changes nothing, if a row already crosses over.

do $$
declare
	r record;
begin
	for r in
		select distinct c.confrelid::regclass::text as parent, t.relname
		from pg_constraint c
		join pg_class t on t.oid = c.confrelid
		where c.contype = 'f' and c.connamespace = 'v2'::regnamespace
			and t.relnamespace = 'v2'::regnamespace and t.relname <> 'organisations'
	loop
		execute format('alter table %s add constraint %I unique (organisation_id, id)', r.parent, r.relname || '_organisation_id_id_key');
	end loop;

	for r in
		select c.conname, c.conrelid::regclass::text as child, child.relname as child_name,
			c.confrelid::regclass::text as parent, a.attname as col, c.confdeltype
		from pg_constraint c
		join pg_class child on child.oid = c.conrelid
		join pg_class parent on parent.oid = c.confrelid
		join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
		where c.contype = 'f' and c.connamespace = 'v2'::regnamespace
			and cardinality(c.conkey) = 1
			and parent.relnamespace = 'v2'::regnamespace and parent.relname <> 'organisations'
	loop
		execute format('alter table %s drop constraint %I', r.child, r.conname);
		execute format(
			'alter table %s add constraint %I foreign key (%I, %I) references %s (organisation_id, id) on delete %s',
			r.child, r.conname,
			case when r.child_name = 'organisations' then 'id' else 'organisation_id' end,
			r.col, r.parent,
			case r.confdeltype
				when 'c' then 'cascade'
				when 'r' then 'restrict'
				when 'n' then format('set null (%I)', r.col)
				else 'no action'
			end
		);
	end loop;
end $$;

-- 7. Frozen PDFs cannot be replaced or deleted; logos and receipts can be deleted.

drop policy files_member_update on v2.files;
drop policy files_member_delete on v2.files;
create policy files_member_delete on v2.files for delete
	using (v2.is_member(organisation_id) and kind in ('logo', 'receipt'));

-- The folder is compared as text: one oddly named object must not break every listing. For
-- signed-in users only, so that other buckets of the project keep working for visitors.
drop policy files_member_select on storage.objects;
drop policy files_member_insert on storage.objects;
drop policy files_member_update on storage.objects;
drop policy files_member_delete on storage.objects;

create or replace function v2.owns_folder(p_folder text)
returns boolean
language sql
stable
security definer
set search_path = v2, pg_temp
as $$
	select exists (
		select 1 from v2.members m
		where m.organisation_id::text = p_folder
			and m.user_id = auth.uid()
			and m.accepted_at is not null
	);
$$;

create policy "files_member_select" on storage.objects for select to authenticated
	using (bucket_id = 'files' and v2.owns_folder((storage.foldername(name))[1]));
create policy "files_member_insert" on storage.objects for insert to authenticated
	with check (bucket_id = 'files' and v2.owns_folder((storage.foldername(name))[1]));
create policy "files_member_delete" on storage.objects for delete to authenticated
	using (
		bucket_id = 'files'
		and v2.owns_folder((storage.foldername(name))[1])
		and (storage.foldername(name))[2] in ('logo', 'receipt')
	);

-- 8. Functions are for signed-in users, not for everybody (the default in Postgres).
--    New functions need the same line in their own migration.

revoke execute on all functions in schema v2 from public;
grant execute on function v2.is_admin(uuid) to authenticated, service_role;
grant execute on function v2.owns_folder(text) to authenticated, service_role;
