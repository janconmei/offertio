-- Bulk import for the migration (tools/migrate). Runs with the service role only.
-- Rows arrive as JSON in column names; the whole batch is upserted by id, so the
-- migration can be repeated until the parity test is green. Finalized documents and
-- their lines are written with the freeze bypass enabled for this transaction.

create or replace function v2.import_rows(p_table text, p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_count integer;
	v_columns text;
	v_updates text;
begin
	if current_setting('role', true) not in ('service_role', 'postgres') and session_user not in ('postgres', 'supabase_admin') then
		raise exception 'import_rows is reserved for the service role' using errcode = 'insufficient_privilege';
	end if;
	if p_table !~ '^[a-z_]+$' or to_regclass(format('v2.%I', p_table)) is null then
		raise exception 'unknown table %', p_table;
	end if;
	perform set_config('v2.bypass_freeze', 'on', true);

	-- Only columns present in the JSON are written, so table defaults (created_at,
	-- updated_at, ...) still apply to keys the caller leaves out.
	select string_agg(format('%I', c.column_name), ', ' order by c.ordinal_position),
	       string_agg(format('%I = excluded.%I', c.column_name, c.column_name), ', ' order by c.ordinal_position)
	           filter (where c.column_name <> 'id')
		into v_columns, v_updates
		from information_schema.columns c
		where c.table_schema = 'v2' and c.table_name = p_table
		  and exists (select 1 from jsonb_array_elements(p_rows) r where r ? c.column_name);
	if v_columns is null or v_columns !~ '(^|, )id(,|$)' then
		raise exception 'rows for % need an id and at least one column', p_table;
	end if;

	execute format(
		'insert into v2.%I (%s) select %s from jsonb_populate_recordset(null::v2.%I, $1) on conflict (id) do update set %s',
		p_table, v_columns, v_columns, p_table, coalesce(v_updates, 'id = excluded.id')
	) using p_rows;
	get diagnostics v_count = row_count;
	return v_count;
end;
$$;

revoke execute on function v2.import_rows(text, jsonb) from public, authenticated;
grant execute on function v2.import_rows(text, jsonb) to service_role;

-- Members edit prefix, pattern and the yearly flag of a sequence; the counter stays
-- with allocate_document_number (Invariante 2).
create or replace function v2.update_number_sequence(p_sequence_id uuid, p_prefix text, p_pattern text, p_year integer)
returns void
language plpgsql
security definer
set search_path = v2, pg_temp
as $$
declare
	v_org uuid;
begin
	select organisation_id into v_org from v2.number_sequences where id = p_sequence_id;
	if v_org is null or not v2.is_member(v_org) then
		raise exception 'number sequence not found' using errcode = 'no_data_found';
	end if;
	update v2.number_sequences
		set prefix = p_prefix, pattern = p_pattern, year = p_year
		where id = p_sequence_id;
end;
$$;
grant execute on function v2.update_number_sequence(uuid, text, text, integer) to authenticated, service_role;
