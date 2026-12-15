#!/bin/bash
# Apply the repo's migrations in order on first boot of an empty data volume.
set -euo pipefail
for f in /migrations/*.sql; do
  echo "migrate: $(basename "$f")"
  psql -v ON_ERROR_STOP=1 -q -U supabase_admin -d postgres -f "$f" >/dev/null
done
