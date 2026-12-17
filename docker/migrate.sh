#!/bin/sh
# Applies supabase/migrations in order, each file in one transaction, and remembers them in
# the same table as the Supabase CLI. Runs on every start; with nothing new it does nothing.
set -eu

run() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

run <<'SQL'
set client_min_messages = warning;
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (
	version text primary key,
	statements text[],
	name text
);
SQL

for file in /migrations/*.sql; do
	base=$(basename "$file" .sql)
	version=${base%%_*}
	name=${base#*_}
	done=$(run -At -c "select 1 from supabase_migrations.schema_migrations where version = '$version'")
	[ -n "$done" ] && continue
	echo "migration $base"
	run --single-transaction -f "$file" \
		-c "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name')"
done
run -c "notify pgrst, 'reload schema'"
echo "database is up to date"
