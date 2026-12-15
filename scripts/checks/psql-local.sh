#!/usr/bin/env bash
# psql against the throwaway local container. Usage: psql-local.sh <db> [psql args...]
# Reads SQL from stdin if no -c/-f given.
C="${PG_CONTAINER:-lms-tenancy-pg}"
DB="$1"; shift
exec docker exec -i "$C" psql -U postgres -d "$DB" "$@"
