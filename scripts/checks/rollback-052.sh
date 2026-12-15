#!/usr/bin/env bash
# Proves supabase/rollback/052_lectern_lesson_notes.down.sql restores the 051 schema:
#   schema dump of (001..051)  ==  schema dump of (001..052 + down script)
# Throwaway local Postgres container only (see tenancy-isolation.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
C="${PG_CONTAINER:-lms-tenancy-pg}"
dump() { docker exec "$C" pg_dump -U postgres -d "$1" -s --no-owner --no-privileges -n lectern | grep -v "^.\(un\)\?restrict "; }
BASE="$(scripts/checks/replay-migrations.sh 51 2>/dev/null | tail -1)"
UP="$(scripts/checks/replay-migrations.sh 52 2>/dev/null | tail -1)"
docker exec -i "$C" psql -U postgres -d "$UP" -qv ON_ERROR_STOP=1 < supabase/rollback/052_lectern_lesson_notes.down.sql >/dev/null
dump "$BASE" > /tmp/rb52-base.sql
dump "$UP" > /tmp/rb52-down.sql
if diff -u /tmp/rb52-base.sql /tmp/rb52-down.sql; then
  echo "ROLLBACK 052: schema identical to 051 ($(wc -l < /tmp/rb52-base.sql) lines compared)"
else
  echo "ROLLBACK 052: SCHEMA DIFFERS" >&2; exit 1
fi
