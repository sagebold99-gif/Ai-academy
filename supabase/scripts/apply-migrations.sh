#!/usr/bin/env bash
# Usage: DATABASE_URL=postgres://... supabase/scripts/apply-migrations.sh
#        DRY_RUN=1 DATABASE_URL=postgres://... supabase/scripts/apply-migrations.sh   (lists, applies nothing)
# Applies every supabase/migrations/*.sql whose version is not yet in supabase_migrations.schema_migrations,
# in file order, each in its own transaction, and records it the same way the Supabase CLI does.
# Our migrations are idempotent, so a re-run after a partial failure is safe.
# With DRY_RUN=1 it only reads: it prints what would be applied and changes nothing, not even the tracking table.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=db-url.sh
source "$here/db-url.sh"
DATABASE_URL="$(db_url_clean "${DATABASE_URL:-}")"
dry="${DRY_RUN:-0}"
if [ "$dry" = 1 ]; then
  has_table="$(psql "$DATABASE_URL" -At -c "select to_regclass('supabase_migrations.schema_migrations') is not null")"
  if [ "$has_table" = t ]; then
    applied="$(psql "$DATABASE_URL" -At -c "select version from supabase_migrations.schema_migrations")"
  else
    applied=""
  fi
else
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q <<'SQL'
create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);
SQL
  applied="$(psql "$DATABASE_URL" -At -c "select version from supabase_migrations.schema_migrations")"
fi
pending=0
for f in "$here"/../migrations/*.sql; do
  base="$(basename "$f" .sql)"
  version="${base%%_*}"
  name="${base#*_}"
  if grep -qx "$version" <<<"$applied"; then
    echo "skip   $base"
    continue
  fi
  pending=$((pending + 1))
  if [ "$dry" = 1 ]; then
    echo "would apply  $base"
    continue
  fi
  echo "apply  $base"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -1 -f "$f"
  # Variables are quoted by psql (:'x'), which works only for input read from stdin, not -c.
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -v version="$version" -v name="$name" \
    <<< "insert into supabase_migrations.schema_migrations (version, name) values (:'version', :'name') on conflict (version) do nothing;"
done
if [ "$dry" = 1 ]; then echo "dry run: $pending migration(s) would be applied, nothing changed"; else echo "done"; fi
