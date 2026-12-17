-- Hardening after the security review (2026-11-09).

-- 1. Served files are typed by their bytes, and stored rows may only claim the three
--    types the app produces or accepts.
alter table v2.files add constraint files_mime_check
	check (mime in ('application/pdf', 'image/png', 'image/jpeg'));
-- The storage schema exists on Supabase only (the PGlite schema tests skip it).
do $$
begin
	if to_regclass('storage.buckets') is not null then
		update storage.buckets
			set allowed_mime_types = array['application/pdf', 'image/png', 'image/jpeg']
			where id = 'files';
	end if;
end $$;

-- 2. One organisation per first login, even when several requests arrive at once.
--    Accepted memberships win over invitation rows another owner may have inserted.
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
	perform pg_advisory_xact_lock(hashtext('ensure_own_organisation:' || v_user_id::text));
	select id into v_member_id from v2.members
		where user_id = v_user_id and accepted_at is not null
		order by created_at limit 1;
	if v_member_id is not null then
		return v_member_id;
	end if;
	select email, raw_user_meta_data into v_email, v_meta from auth.users where id = v_user_id;
	return v2.bootstrap_organisation(v_user_id, v_email, coalesce(v_meta, '{}'::jsonb));
end;
$$;

-- 3. Owners may add other users only as pending invitations; the invited user accepts
--    by setting accepted_at themselves (no invitation UI yet, the model is ready).
drop policy if exists members_owner_insert on v2.members;
create policy members_owner_insert on v2.members for insert
	with check (
		v2.is_owner(organisation_id)
		and (user_id = auth.uid() or accepted_at is null)
	);
