#!/usr/bin/env bash
# Proves supabase/rollback/047_lectern_stream_video.down.sql restores the 046 schema:
#   schema dump of (001..046)  ==  schema dump of (001..047 + down script)
# Throwaway local Postgres container only (see tenancy-isolation.sh).
set -euo pipefail
cd "$(dirname "$0")/../.."
C="${PG_CONTAINER:-lms-tenancy-pg}"
dump() { docker exec "$C" pg_dump -U postgres -d "$1" -s --no-owner --no-privileges -n lectern | grep -v "^.\(un\)\?restrict "; }
BASE="$(scripts/checks/replay-migrations.sh 46 2>/dev/null | tail -1)"
UP="$(scripts/checks/replay-migrations.sh 47 2>/dev/null | tail -1)"
docker exec -i "$C" psql -U postgres -d "$UP" -qv ON_ERROR_STOP=1 < supabase/rollback/047_lectern_stream_video.down.sql >/dev/null
dump "$BASE" > /tmp/rb47-base.sql
dump "$UP" > /tmp/rb47-down.sql
if diff -u /tmp/rb47-base.sql /tmp/rb47-down.sql; then
  echo "ROLLBACK 047: schema identical to 046 ($(wc -l < /tmp/rb47-base.sql) lines compared)"
else
  echo "ROLLBACK 047: SCHEMA DIFFERS" >&2; exit 1
fi
