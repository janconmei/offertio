-- Users that existed before v2 (old app) never passed the signup trigger. The host
-- calls this once when a signed-in user has no membership; it mirrors the trigger
-- and is idempotent, so a second call returns the existing membership.
create or replace function v2.bootstrap_organisation(p_user_id uuid, p_email text, p_meta jsonb)
returns uuid
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_org_id uuid := gen_random_uuid();
	v_member_id uuid := gen_random_uuid();
	v_name text := coalesce(nullif(p_meta->>'company_name', ''), nullif(p_meta->>'full_name', ''), p_email, 'Meine Organisation');
begin
	insert into v2.organisations (id, name, email) values (v_org_id, v_name, coalesce(p_email, ''));
	insert into v2.members (id, organisation_id, user_id, role, accepted_at)
		values (v_member_id, v_org_id, p_user_id, 'owner', now());
	insert into v2.number_sequences (id, organisation_id, document_type, prefix) values
		(gen_random_uuid(), v_org_id, 'offer', 'OFF-'),
		(gen_random_uuid(), v_org_id, 'invoice', 'INV-'),
		(gen_random_uuid(), v_org_id, 'delivery_note', 'DN-'),
		(gen_random_uuid(), v_org_id, 'credit_note', 'CN-');
	insert into v2.subscriptions (id, organisation_id) values (gen_random_uuid(), v_org_id);
	return v_member_id;
end;
$$;

create or replace function v2.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
begin
	perform v2.bootstrap_organisation(new.id, new.email, new.raw_user_meta_data);
	return new;
end;
$$;

-- Called by the signed-in user themselves; the user id comes from the JWT, never from input.
create or replace function v2.ensure_own_organisation()
returns uuid
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_user_id uuid := auth.uid();
	v_member_id uuid;
	v_email text;
	v_meta jsonb;
begin
	if v_user_id is null then
		raise exception 'not signed in' using errcode = 'insufficient_privilege';
	end if;
	select id into v_member_id from v2.members where user_id = v_user_id order by created_at limit 1;
	if v_member_id is not null then
		return v_member_id;
	end if;
	select email, raw_user_meta_data into v_email, v_meta from auth.users where id = v_user_id;
	return v2.bootstrap_organisation(v_user_id, v_email, coalesce(v_meta, '{}'::jsonb));
end;
$$;

revoke all on function v2.bootstrap_organisation(uuid, text, jsonb) from public, authenticated;
grant execute on function v2.ensure_own_organisation() to authenticated;

-- The owner guard must not block a cascading delete of the whole organisation.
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
		if new.organisation_id <> old.organisation_id or new.user_id <> old.user_id then
			raise exception 'members cannot move between organisations or users' using errcode = 'insufficient_privilege';
		end if;
		if new.role is distinct from old.role and not v2.is_owner(old.organisation_id) then
			raise exception 'only owners change roles' using errcode = 'insufficient_privilege';
		end if;
	end if;
	if old.role = 'owner' and (tg_op = 'DELETE' or new.role <> 'owner') then
		-- Organisation already gone: this is the cascade of its deletion.
		if tg_op = 'DELETE' and not exists (select 1 from v2.organisations o where o.id = old.organisation_id) then
			return old;
		end if;
		select count(*) into v_other_owners from v2.members m
			where m.organisation_id = old.organisation_id and m.role = 'owner' and m.id <> old.id;
		if v_other_owners = 0 then
			raise exception 'the last owner cannot be removed or demoted' using errcode = 'check_violation';
		end if;
	end if;
	return coalesce(new, old);
end;
$$;
