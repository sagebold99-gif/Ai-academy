#!/usr/bin/env bash
# Usage: DATABASE_URL=postgres://... supabase/scripts/apply-migrations.sh
# Applies every supabase/migrations/*.sql whose version is not yet in supabase_migrations.schema_migrations,
# in file order, each in its own transaction, and records it the same way the Supabase CLI does.
# Our migrations are idempotent, so a re-run after a partial failure is safe.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
SQL
applied="$(psql "$DATABASE_URL" -At -c "select version from supabase_migrations.schema_migrations")"
for f in "$here"/../migrations/*.sql; do
  base="$(basename "$f" .sql)"
  version="${base%%_*}"
  name="${base#*_}"
  if grep -qx "$version" <<<"$applied"; then
    echo "skip   $base"
    continue
  fi
  echo "apply  $base"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -1 -f "$f"
  # Variables are quoted by psql (:'x'), which works only for input read from stdin, not -c.
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -v version="$version" -v name="$name" \
    <<< "insert into supabase_migrations.schema_migrations (version, name) values (:'version', :'name') on conflict (version) do nothing;"
done
echo "done"
