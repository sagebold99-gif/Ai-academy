#!/usr/bin/env bash
# Writes a job's result to ops.beats, or reads the last good value back (docs/automation/clock-and-health.md).
# Usage: DATABASE_URL=... record-beat.sh <key> <true|false> [detail] [value]
#        DATABASE_URL=... record-beat.sh last-value <key>
# Before migration 20261224500000 is applied there is nowhere to write: it warns and carries on.
set -euo pipefail
: "${DATABASE_URL:?set DATABASE_URL}"
sql() { psql "$DATABASE_URL" -X -q -At -v ON_ERROR_STOP=1 "$@"; }

if [ "$(sql -c "select to_regprocedure('ops.beat(text,boolean,text,bigint)') is not null")" != "t" ]; then
  echo "::warning::ops.beats does not exist in this database yet, so the result was not recorded." >&2
  exit 0
fi
if [ "${1:-}" = "last-value" ]; then
  sql -v key="${2:?key}" <<< "select value from ops.beats where key = :'key'"
else
  sql -o /dev/null -v key="${1:?key}" -v ok="${2:?true or false}" -v detail="${3:-}" -v value="${4:-}" \
    <<< "select ops.beat(:'key', :'ok'::boolean, nullif(:'detail', ''), nullif(:'value', '')::bigint)"
fi
