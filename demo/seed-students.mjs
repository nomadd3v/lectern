// Adds a handful of synthetic students (approved, enrolled in the demo courses) so the roster and
// gradebook screens have something to show. Local stack only (see scripts/lib/seed-guard.mjs).
import { execFileSync } from "node:child_process";
import { requireLocalTarget, requirePassword } from "../scripts/lib/seed-guard.mjs";

const { url, serviceKey } = requireLocalTarget();
const DB_URL = process.env.SEED_DB_URL;
const PASSWORD = requirePassword("SEED_DEMO_PASSWORD");
const sql = (q) => execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" });

const STUDENTS = [
  ["Sarah Mitchell", "sarah.mitchell"], ["David Okafor", "david.okafor"], ["Grace Kim", "grace.kim"],
  ["Marcus Rivera", "marcus.rivera"], ["Emily Tran", "emily.tran"], ["Ruth Adeyemi", "ruth.adeyemi"],
];
for (const [name, local] of STUDENTS) {
  const res = await fetch(`${url}/auth/v1/admin/users`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      email: `${local}@demo.example.test`, password: PASSWORD, email_confirm: true,
      user_metadata: { app_source: "lectern", full_name: name },
    }),
  });
  if (!res.ok && res.status !== 422) console.error(`${local}: HTTP ${res.status}`);
}
sql(`update lectern.profiles set role='student', status='approved' where email like '%@demo.example.test'`);
sql(`insert into lectern.enrollments (course_id, student_id, status, enrolled_by)
     select c.id, p.id, 'active', (select id from lectern.profiles where email='lms-instructor-test@example.test')
     from lectern.courses c cross join lectern.profiles p
     where p.email like '%@demo.example.test' and c.title like 'BIB 101%' and c.deleted_at is null
     on conflict (course_id, student_id) do nothing`);
console.log(`seeded ${STUDENTS.length} demo students`);
