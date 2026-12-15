// Dev verification: sign in as test users and confirm RLS shapes.
// Reads NEXT_PUBLIC_* from .env.local via --env-file (see package.json usage).
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PASSWORD = process.env.E2E_TEST_PASSWORD;
if (!PASSWORD) throw new Error("E2E_TEST_PASSWORD not set (never hardcode it)");

async function tokenFor(email) {
  const res = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${email}: ${JSON.stringify(body)}`);
  return body.access_token;
}

async function rest(token, path) {
  const res = await fetch(`${URL}/rest/v1/${path}`, {
    headers: {
      apikey: ANON,
      Authorization: `Bearer ${token}`,
      "Accept-Profile": "lectern",
      "Content-Profile": "lectern",
    },
  });
  return { status: res.status, body: await res.json() };
}

const admin = await tokenFor("lms-admin-test@example.test");
const student = await tokenFor("lms-student-test@example.test");

const a = await rest(admin, "profiles?select=email,role,status&order=email");
console.log(`admin sees ${a.body.length} profiles:`, JSON.stringify(a.body));

const s = await rest(student, "profiles?select=email,role,status");
console.log(`pending student sees ${s.body.length}:`, JSON.stringify(s.body));

const q = await rest(student, "quiz_answers?select=*");
console.log(`student quiz_answers: status=${q.status} rows=${Array.isArray(q.body) ? q.body.length : JSON.stringify(q.body)}`);
