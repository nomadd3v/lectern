// Dev seeding: creates three confirmed test users via the auth admin API so
// every role is exercisable before real users exist. Idempotent-ish: skips
// existing emails. The service key is fetched at runtime and never written to
// disk. Test accounts are throwaway — delete before real launch.
//   SEED_API_URL=http://127.0.0.1:54321 SEED_SERVICE_ROLE_KEY=… SEED_TEST_PASSWORD=… node scripts/seed-test-users.mjs
import { requireLocalTarget, requirePassword } from "./lib/seed-guard.mjs";
// Local stack only (SEED_API_URL + SEED_SERVICE_ROLE_KEY); never a hosted project.
const { url: SUPABASE_URL, serviceKey } = requireLocalTarget();


const USERS = [
  { email: "lms-admin-test@example.test", name: "Test Admin" },
  { email: "lms-instructor-test@example.test", name: "Test Instructor" },
  { email: "lms-student-test@example.test", name: "Test Student" },
];
const PASSWORD = requirePassword("SEED_TEST_PASSWORD");

for (const u of USERS) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: u.email,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { app_source: "lectern", full_name: u.name },
    }),
  });
  const body = await res.json();
  if (res.ok) {
    console.log(`created ${u.email} (${body.id})`);
  } else {
    console.log(`skip ${u.email}: ${body.msg ?? body.message ?? res.status}`);
  }
}
console.log("test users seeded (password taken from SEED_TEST_PASSWORD)");
