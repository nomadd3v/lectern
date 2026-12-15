#!/usr/bin/env bash
# Replay migrations into a fresh database on the THROWAWAY local Postgres container
# (default container: lms-tenancy-pg, bound to 127.0.0.1 only). Prints the DB name.
# Usage: scripts/checks/replay-migrations.sh [max_migration_number]
set -euo pipefail
cd "$(dirname "$0")/../.."
C="${PG_CONTAINER:-lms-tenancy-pg}"
psqlc() { docker exec -i "$C" psql -U postgres -qv ON_ERROR_STOP=1 "$@"; }
DB="replay_$(date +%s)_$$"
psqlc -d postgres -c "create database $DB" >&2
psqlc -d "$DB" < scripts/checks/sql/supabase-stubs.sql >&2
MAX="${1:-999}"
for f in supabase/migrations/*.sql; do
  n=$(basename "$f" | cut -c1-3)
  [ "$((10#$n))" -le "$MAX" ] || continue
  psqlc -d "$DB" < "$f" >/dev/null || { echo "FAILED: $f" >&2; exit 1; }
done
echo "$DB"
