#!/usr/bin/env bash
# Proves supabase/rollback/040_lectern_ad_attribution.down.sql restores the 039 schema:
#   schema dump of (001..039)  ==  schema dump of (001..040 + down script)
# Throwaway local Postgres container only (see tenancy-isolation.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
C="${PG_CONTAINER:-lms-tenancy-pg}"
dump() { docker exec "$C" pg_dump -U postgres -d "$1" -s --no-owner --no-privileges -n lectern | grep -v "^.\(un\)\?restrict "; }
BASE="$(scripts/checks/replay-migrations.sh 39 2>/dev/null | tail -1)"
UP="$(scripts/checks/replay-migrations.sh 40 2>/dev/null | tail -1)"
docker exec -i "$C" psql -U postgres -d "$UP" -qv ON_ERROR_STOP=1 < supabase/rollback/040_lectern_ad_attribution.down.sql >/dev/null
dump "$BASE" > /tmp/rb40-base.sql
dump "$UP" > /tmp/rb40-down.sql
if diff -u /tmp/rb40-base.sql /tmp/rb40-down.sql; then
  echo "ROLLBACK 040: schema identical to 039 ($(wc -l < /tmp/rb40-base.sql) lines compared)"
else
  echo "ROLLBACK 040: SCHEMA DIFFERS" >&2; exit 1
fi
