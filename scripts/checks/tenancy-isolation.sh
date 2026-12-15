#!/usr/bin/env bash
# Replay migrations 001..N into a fresh DB on the THROWAWAY local Postgres container and
# run the tenancy isolation assertions. Container is bound to 127.0.0.1 only.
#   docker run -d --name lms-tenancy-pg -p 127.0.0.1:<leased port>:5432 -e POSTGRES_PASSWORD=pw postgres:16
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="$(scripts/checks/replay-migrations.sh "$@" | tail -1)"
docker exec -i "${PG_CONTAINER:-lms-tenancy-pg}" psql -U postgres -d "$DB" -qAt -v ON_ERROR_STOP=1 < scripts/checks/tenancy-isolation.sql
