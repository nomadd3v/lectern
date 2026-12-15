#!/usr/bin/env bash
# Replay all migrations into a fresh DB on the THROWAWAY local Postgres container and
# run the ad-attribution assertions (see tenancy-isolation.sh for the container recipe).
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="$(scripts/checks/replay-migrations.sh | tail -1)"
docker exec -i "${PG_CONTAINER:-lms-tenancy-pg}" psql -U postgres -d "$DB" -qAt -v ON_ERROR_STOP=1 < scripts/checks/ad-attribution.sql
