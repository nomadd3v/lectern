#!/usr/bin/env bash
# Proves supabase/rollback/039_lectern_tenancy.down.sql restores the 038 schema exactly:
#   schema dump of (001..038)  ==  schema dump of (001..039 + down script)
# Throwaway local Postgres container only (see tenancy-isolation.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
C="${PG_CONTAINER:-lms-tenancy-pg}"
dump() { docker exec "$C" pg_dump -U postgres -d "$1" -s --no-owner --no-privileges -n lectern | grep -v "^.\(un\)\?restrict "; }
BASE="$(scripts/checks/replay-migrations.sh 38 | tail -1)"
UP="$(scripts/checks/replay-migrations.sh 39 | tail -1)"
docker exec -i "$C" psql -U postgres -d "$UP" -qv ON_ERROR_STOP=1 < supabase/rollback/039_lectern_tenancy.down.sql >/dev/null
dump "$BASE" > /tmp/rb-base.sql
dump "$UP" > /tmp/rb-down.sql
if diff -u /tmp/rb-base.sql /tmp/rb-down.sql; then
  echo "ROLLBACK 039: schema identical to 038 ($(wc -l < /tmp/rb-base.sql) lines compared)"
else
  echo "ROLLBACK 039: SCHEMA DIFFERS" >&2; exit 1
fi
