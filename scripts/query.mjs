// Dev helper: run a read-only diagnostic query via the management API.
// Usage: node scripts/query.mjs "select 1"
const PROJECT_REF = process.env.SUPABASE_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
if (!token || !process.argv[2]) {
  console.error("need SUPABASE_ACCESS_TOKEN and a query arg");
  process.exit(1);
}
const res = await fetch(
  `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
  {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: process.argv[2] }),
  }
);
console.log(res.status, JSON.stringify(await res.json()).slice(0, 2000));
