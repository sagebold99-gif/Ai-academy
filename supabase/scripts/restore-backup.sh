#!/usr/bin/env bash
# Restore a db-backup artifact into an EMPTY database (a new Supabase project, or a local Postgres for a drill).
# Usage: DATABASE_URL=postgres://... BACKUP_PASSPHRASE=... supabase/scripts/restore-backup.sh db-YYYYMMDDTHHMMZ.dump.gpg
# Needs psql, pg_restore and gpg. Steps: decrypt -> apply every migration -> sign-in accounts -> app data.
# Data is loaded with session_replication_role=replica so triggers (welcome emails, audit rows) don't fire twice.
set -euo pipefail
file="${1:?path to the .dump.gpg file}"
: "${DATABASE_URL:?set DATABASE_URL to the empty target database}"
: "${BACKUP_PASSPHRASE:?set BACKUP_PASSPHRASE}"
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
umask 077

gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt --output "$work/db.tar" "$file" 3<<<"$BACKUP_PASSPHRASE"
tar -C "$work" -xf "$work/db.tar"
test -s "$work/app.dump" && test -f "$work/auth-data.sql"

existing="$(psql "$DATABASE_URL" -At -c "select count(*) from auth.users")"
if [ "$existing" != "0" ]; then
  echo "The target already has $existing sign-in accounts. Restore only into an empty project." >&2
  exit 1
fi

echo "1/3 migrations"
PGOPTIONS="-c client_min_messages=warning" bash "$here/apply-migrations.sh"

echo "2/3 sign-in accounts"
PGOPTIONS="-c session_replication_role=replica" psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 -o /dev/null -f "$work/auth-data.sql"

echo "3/3 app data"
# Migrations seed one row in each settings table; the backup's own row replaces it.
psql "$DATABASE_URL" -q -v ON_ERROR_STOP=1 \
  -c "delete from public.billing_settings" -c "delete from public.referral_settings"
PGOPTIONS="-c session_replication_role=replica" pg_restore --dbname="$DATABASE_URL" --data-only --no-owner \
  --no-privileges --exit-on-error "$work/app.dump"

psql "$DATABASE_URL" -At -c "select 'accounts ' || count(*) from auth.users" \
  -c "select 'profiles ' || count(*) from public.profiles" \
  -c "select 'courses ' || count(*) from public.courses" \
  -c "select 'orders ' || count(*) from public.orders"
echo "restore done"
