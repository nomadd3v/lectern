// User-approved seeding step ("promote the admin one via SQL"): make the
// lms-admin-test account an approved admin so the approval UI can be exercised
// for the other test users. Touches ONLY the lectern.profiles row of the
// throwaway test account created by scripts/seed-test-users.mjs.
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token) {
  console.error("SUPABASE_ACCESS_TOKEN not set");
  process.exit(1);
}

const query = `
  update lectern.profiles
  set role = 'admin', status = 'approved'
  where email = 'lms-admin-test@example.test'
  returning email, role, status;
`;

const res = await fetch(
  `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  }
);
const body = await res.json();
if (!res.ok) {
  console.error(`FAILED ${res.status}: ${JSON.stringify(body)}`);
  process.exit(1);
}
console.log(JSON.stringify(body));
