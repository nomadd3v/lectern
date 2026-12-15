#!/usr/bin/env bash
# Proves supabase/rollback/051_lectern_pipeline_events.down.sql restores the 050 schema:
#   schema dump of (001..050)  ==  schema dump of (001..051 + down script)
# Throwaway local Postgres container only (see tenancy-isolation.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
C="${PG_CONTAINER:-lms-tenancy-pg}"
dump() { docker exec "$C" pg_dump -U postgres -d "$1" -s --no-owner --no-privileges -n lectern | grep -v "^.\(un\)\?restrict "; }
BASE="$(scripts/checks/replay-migrations.sh 50 2>/dev/null | tail -1)"
UP="$(scripts/checks/replay-migrations.sh 51 2>/dev/null | tail -1)"
docker exec -i "$C" psql -U postgres -d "$UP" -qv ON_ERROR_STOP=1 < supabase/rollback/051_lectern_pipeline_events.down.sql >/dev/null
dump "$BASE" > /tmp/rb51-base.sql
dump "$UP" > /tmp/rb51-down.sql
if diff -u /tmp/rb51-base.sql /tmp/rb51-down.sql; then
  echo "ROLLBACK 051: schema identical to 050 ($(wc -l < /tmp/rb51-base.sql) lines compared)"
else
  echo "ROLLBACK 051: SCHEMA DIFFERS" >&2; exit 1
fi
