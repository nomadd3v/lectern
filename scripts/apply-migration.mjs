// Applies a migration file to the shared Supabase project via the management
// API (records into supabase_migrations.schema_migrations — the project's one
// migration home, per ADR-022). Usage:
//   node scripts/apply-migration.mjs supabase/migrations/001_lectern_schema.sql
import { readFileSync } from "node:fs";
import { basename } from "node:path";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("SUPABASE_ACCESS_TOKEN not set (run under direnv exec)");
  process.exit(1);
}
const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/apply-migration.mjs <migration.sql>");
  process.exit(1);
}
const query = readFileSync(file, "utf8");
const name = basename(file, ".sql");

const res = await fetch(
  `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name, query }),
  }
);
const body = await res.text();
if (!res.ok) {
  console.error(`FAILED ${res.status}: ${body}`);
  process.exit(1);
}
console.log(`applied ${name}: ${res.status} ${body.slice(0, 200)}`);
