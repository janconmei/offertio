-- Follow-up to 20261108120000_v2_schema.sql (already applied to the project).

-- 1. The unique index on generated expense copies must not be partial: PostgREST's
--    `on conflict (parent_expense_id, date) do nothing` cannot name an index predicate,
--    and Postgres only infers a partial index when the predicate is repeated. NULL
--    parents (templates and manual expenses) never collide, so the full index is safe.
drop index if exists v2.expenses_parent_date_unique;
create unique index expenses_parent_date_unique on v2.expenses(parent_expense_id, date);

-- 2. An organisation always keeps at least one owner: the last owner can neither
--    demote themselves nor leave.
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
		select count(*) into v_other_owners from v2.members m
			where m.organisation_id = old.organisation_id and m.role = 'owner' and m.id <> old.id;
		if v_other_owners = 0 then
			raise exception 'the last owner cannot be removed or demoted' using errcode = 'check_violation';
		end if;
	end if;
	return coalesce(new, old);
end;
$$;

drop trigger if exists members_guard on v2.members;
create trigger members_guard before update or delete on v2.members
	for each row execute function v2.guard_member_changes();
