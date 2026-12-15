#!/usr/bin/env bash
# Seed the local demo stack with synthetic people and courses, then print the env for `npm run dev`.
# Needs: node 20+, psql on PATH, and the stack from docker-compose.demo.yml running.
#   bash demo/seed.sh
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . demo/.env; set +a
API="http://127.0.0.1:${DEMO_API_PORT:-54380}"
DB="postgresql://supabase_admin:postgres@127.0.0.1:${DEMO_DB_PORT:-54422}/postgres"
# One throwaway password for every demo account (printed at the end, local stack only).
export SEED_DEMO_PASSWORD="${SEED_DEMO_PASSWORD:-demo-$(openssl rand -hex 6)}"
export SEED_TEST_PASSWORD="$SEED_DEMO_PASSWORD"
export SEED_API_URL="$API" SEED_SERVICE_ROLE_KEY="$SERVICE_KEY" SEED_DB_URL="$DB"

node scripts/seed-test-users.mjs
psql "$DB" -X -q -v ON_ERROR_STOP=1 <<'SQL'
update lectern.profiles set role='admin',      status='approved' where email='lms-admin-test@example.test';
update lectern.profiles set role='instructor', status='approved' where email='lms-instructor-test@example.test';
update lectern.profiles set role='student',    status='approved' where email='lms-student-test@example.test';
SQL
node scripts/seed-demo-course.mjs
node demo/seed-students.mjs

cat <<MSG

Demo ready. Start the app with:
  NEXT_PUBLIC_SUPABASE_URL=$API NEXT_PUBLIC_SUPABASE_ANON_KEY=$ANON_KEY \\
  SUPABASE_SERVICE_ROLE_KEY=$SERVICE_KEY AI_PROVIDER=simulated npm run dev
Sign in at http://localhost:3000/login as lms-admin-test@example.test, lms-instructor-test@example.test
or lms-student-test@example.test, password: $SEED_DEMO_PASSWORD
MSG
