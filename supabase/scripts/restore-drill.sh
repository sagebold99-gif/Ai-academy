#!/usr/bin/env bash
# Proves a backup can be restored: starts an empty Postgres 17 in Docker, restores the backup into it with
# restore-backup.sh, checks that accounts and courses came back, and throws the database away.
# Usage: BACKUP_PASSPHRASE=... supabase/scripts/restore-drill.sh db-YYYYMMDDTHHMMZ.dump.gpg
# DRILL_DATABASE_URL=<empty database> uses that database instead of Docker (needs psql and pg_restore 17+).
set -euo pipefail
file="$(realpath "${1:?path to the .dump.gpg file}")"
: "${BACKUP_PASSPHRASE:?set BACKUP_PASSPHRASE}"
unset DATABASE_URL # never the live database
root="$(cd "$(dirname "$0")/../.." && pwd)"

if [ -z "${DRILL_DATABASE_URL:-}" ]; then
  name="restore-drill-$$"
  trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
  # No published port: only commands run inside this container reach the restored data.
  docker run -d --name "$name" -e POSTGRES_HOST_AUTH_METHOD=trust \
    -v "$root:/repo:ro" -v "$file:/backup.gpg:ro" postgres:17 >/dev/null
  for _ in $(seq 1 60); do
    # Over TCP: the image's first, temporary server listens on its socket only.
    docker exec "$name" pg_isready -q -h 127.0.0.1 -U postgres && ready=1 && break
    sleep 1
  done
  [ "${ready:-}" = 1 ] || { echo "the empty database did not start" >&2; exit 1; }
  docker exec -e BACKUP_PASSPHRASE -e DRILL_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/postgres \
    "$name" bash /repo/supabase/scripts/restore-drill.sh /backup.gpg
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
umask 077
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 --decrypt "$file" 3<<<"$BACKUP_PASSPHRASE" \
  | tar -C "$work" -xf - auth-structure.sql
sql() { psql "$DRILL_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 "$@"; }
# Supabase's roles and functions (the same stand-in the tests use), then its real account tables from the backup.
PGOPTIONS="-c client_min_messages=warning" sql -f "$root/supabase/tests/00_supabase_stub.sql"
sql -c "drop table auth.users cascade" -c "drop table if exists auth.identities"
sql -o /dev/null -f "$work/auth-structure.sql"
sql -c "alter table auth.users add primary key (id)"
DATABASE_URL="$DRILL_DATABASE_URL" bash "$root/supabase/scripts/restore-backup.sh" "$file"
bad="$(sql -At -c "select concat_ws(', ',
  case when not exists (select 1 from auth.users) then 'no accounts' end,
  case when (select count(*) from auth.users) <> (select count(*) from public.profiles) then 'accounts and profiles differ' end,
  case when not exists (select 1 from public.courses) then 'no courses' end)")"
[ -z "$bad" ] || { echo "restore check failed: $bad" >&2; exit 1; }
echo "restore check passed"
