// Optional extra, not run by demo/seed.sh: it also needs a "BIB 201" course with three quizzes, which
// scripts/seed-demo-course.mjs does not create, and stops with an error without it.
// Demo seeding: a realistic student community across lifecycle stages, plus a
// historic cohort (Spring 2026 — completed, graded, certificated) and a
// current one (Summer 2026 — in flight). Additive-only (ADR-002 safe);
// idempotent: skips entirely if the first demo email already exists.
// Demo accounts use @demo.example.test — delete before real launch alongside
// the lms-*-test accounts.
import { execFileSync } from "node:child_process";
import { requireLocalTarget, requirePassword, isLocalUrl } from "./lib/seed-guard.mjs";

// Local stack only: auth users via the local API, SQL via psql on a LOCAL db.
//   SEED_API_URL=http://127.0.0.1:54321 SEED_SERVICE_ROLE_KEY=… \
//   SEED_DB_URL=postgresql://postgres:…@127.0.0.1:54322/postgres \
//   SEED_DEMO_PASSWORD=… node scripts/seed-demo-community.mjs
const { url: SUPABASE_URL, serviceKey } = requireLocalTarget();
const DB_URL = process.env.SEED_DB_URL;
if (!DB_URL || !isLocalUrl(DB_URL.replace(/^postgres(ql)?:/, "http:"))) {
  console.error("Refusing to run: SEED_DB_URL must point at a local Postgres.");
  process.exit(1);
}

/** Runs SQL through psql; SELECTs come back as an array of row objects. */
async function sql(query) {
  const isSelect = /^\s*(with|select)\b/i.test(query);
  const q = isSelect
    ? `select coalesce(json_agg(t), '[]'::json) from (${query.replace(/;\s*$/, "")}) t`
    : query;
  const out = execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", q], {
    encoding: "utf8",
  }).trim();
  return isSelect ? JSON.parse(out || "[]") : [];
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;

// ── Demo people ───────────────────────────────────────────────────────────────
const PASSWORD = requirePassword("SEED_DEMO_PASSWORD");
const STUDENTS = [
  { email: "sarah.mitchell@demo.example.test", name: "Sarah Mitchell" },
  { email: "david.okafor@demo.example.test", name: "David Okafor" },
  { email: "grace.kim@demo.example.test", name: "Grace Kim" },
  { email: "marcus.rivera@demo.example.test", name: "Marcus Rivera" },
  { email: "emily.tran@demo.example.test", name: "Emily Tran" },
  { email: "john.baxter@demo.example.test", name: "John Baxter" },
  { email: "ruth.adeyemi@demo.example.test", name: "Ruth Adeyemi" },
  { email: "peter.vance@demo.example.test", name: "Peter Vance" }, // stays pending
];

// Idempotency guard.
const existing = await sql(
  `select 1 from lectern.profiles where email = ${lit(STUDENTS[0].email)}`
);
if (existing.length > 0) {
  console.log("Already seeded — skipping.");
  process.exit(0);
}

// ── Create auth users (trigger creates pending student profiles) ─────────────
for (const u of STUDENTS) {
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
  if (!res.ok) {
    console.log(`user ${u.email}: ${body.msg ?? body.message ?? res.status}`);
  } else {
    console.log(`created ${u.email}`);
  }
}

// ── Look up ids ───────────────────────────────────────────────────────────────
const ids = Object.fromEntries(
  (
    await sql(`select email, id from lectern.profiles
       where email like '%@demo.example.test'`)
  ).map((r) => [r.email, r.id])
);
const byName = (n) => ids[STUDENTS.find((s) => s.name === n).email];

const [instructor] = await sql(
  `select id from lectern.profiles where email = 'lms-instructor-test@example.test'`
);
const courses = Object.fromEntries(
  (
    await sql(`select id, title from lectern.courses
       where deleted_at is null and title similar to '(BIB|THE) %'`)
  ).map((r) => [r.title.split(" ")[0] + r.title.split(" ")[1], r.id])
);
const bib101 = courses["BIB101"];
const the201 = courses["THE201"];
const bib201 = courses["BIB201"];
if (!bib101 || !the201 || !bib201) {
  throw new Error(`missing demo courses: ${JSON.stringify(courses)}`);
}

const lessonsOf = async (courseId) =>
  (
    await sql(`select id from lectern.lessons where course_id = '${courseId}'
       and deleted_at is null order by sort_order`)
  ).map((r) => r.id);
const bib101Lessons = await lessonsOf(bib101);
const the201Lessons = await lessonsOf(the201);
const bib201Lessons = await lessonsOf(bib201);

const bib201Quizzes = (
  await sql(`select id, title from lectern.quizzes where course_id = '${bib201}'
     and deleted_at is null order by created_at`)
).map((r) => r.id);
const [bib101Quiz] = (
  await sql(`select q.id, count(qq.id)::int as n from lectern.quizzes q
     join lectern.quiz_questions qq on qq.quiz_id = q.id and qq.deleted_at is null
     where q.course_id = '${bib101}' and q.deleted_at is null group by q.id`)
);
const [bib101Assignment] = await sql(
  `select id, points_possible from lectern.assignments
     where course_id = '${bib101}' and deleted_at is null limit 1`
);
const [bib201Paper1] = await sql(
  `select id, points_possible from lectern.assignments
     where course_id = '${bib201}' and deleted_at is null order by due_at limit 1`
);

// ── Approvals (Peter stays pending) ──────────────────────────────────────────
await sql(`update lectern.profiles set status = 'approved'
   where email like '%@demo.example.test'
   and email <> 'peter.vance@demo.example.test'`);
console.log("approved 7 of 8 (Peter Vance stays pending)");

// ── Cohorts + course assignment ───────────────────────────────────────────────
await sql(`insert into lectern.cohorts (name, starts_on, ends_on, sort_order)
   values ('Spring 2026', '2026-01-13', '2026-05-15', 1),
          ('Summer 2026', '2026-06-01', '2026-08-21', 2)
   on conflict do nothing`);
await sql(`update lectern.courses c
   set cohort_id = (select id from lectern.cohorts where name = 'Spring 2026' and deleted_at is null)
   where c.id in ('${bib101}', '${the201}')`);
await sql(`update lectern.courses c
   set cohort_id = (select id from lectern.cohorts where name = 'Summer 2026' and deleted_at is null)
   where c.id = '${bib201}'`);
console.log("cohorts: Spring 2026 (BIB 101, THE 201) · Summer 2026 (BIB 201)");

// ── Enrollments ───────────────────────────────────────────────────────────────
const enroll = async (courseId, student, createdAt, completedAt, status = "active") =>
  sql(`insert into lectern.enrollments
       (course_id, student_id, status, enrolled_by, created_at, completed_at)
       values ('${courseId}', '${student}', '${status}', '${instructor.id}',
               '${createdAt}', ${completedAt ? `'${completedAt}'` : "null"})
       on conflict (course_id, student_id) do nothing`);

// Spring 2026 — completed history.
for (const name of ["Sarah Mitchell", "David Okafor", "Grace Kim"]) {
  await enroll(bib101, byName(name), "2026-01-15", "2026-05-12");
}
await enroll(the201, byName("Grace Kim"), "2026-01-15", "2026-05-14");
// Summer 2026 — in flight.
for (const name of ["Sarah Mitchell", "Marcus Rivera", "Emily Tran", "John Baxter"]) {
  await enroll(bib201, byName(name), "2026-06-02", null);
}
await enroll(bib201, byName("Ruth Adeyemi"), "2026-06-02", null, "dropped");
console.log("enrollments seeded (incl. one dropped)");

// ── Historic coursework: BIB 101 fully done, THE 201 lessons for Grace ───────
const complete = async (lessonIds, student, at) => {
  for (const l of lessonIds) {
    await sql(`insert into lectern.lesson_completions (lesson_id, student_id, completed_at)
       values ('${l}', '${student}', '${at}') on conflict do nothing`);
  }
};
for (const name of ["Sarah Mitchell", "David Okafor", "Grace Kim"]) {
  await complete(bib101Lessons, byName(name), "2026-05-01");
}
await complete(the201Lessons, byName("Grace Kim"), "2026-05-06");

if (bib101Quiz) {
  const scores = { "Sarah Mitchell": 1, "David Okafor": 1, "Grace Kim": 1 };
  for (const [name, frac] of Object.entries(scores)) {
    await sql(`insert into lectern.quiz_attempts
       (quiz_id, student_id, attempt_number, answers, score, total, submitted_at)
       values ('${bib101Quiz.id}', '${byName(name)}', 1, '{}',
               ${Math.round(bib101Quiz.n * frac)}, ${bib101Quiz.n}, '2026-04-20')
       on conflict do nothing`);
  }
}
if (bib101Assignment) {
  const grades = { "Sarah Mitchell": 92, "David Okafor": 85, "Grace Kim": 97 };
  for (const [name, score] of Object.entries(grades)) {
    await sql(`insert into lectern.submissions
       (assignment_id, student_id, body_text, submitted_at, score, feedback, graded_by, graded_at)
       values ('${bib101Assignment.id}', '${byName(name)}',
               ${lit(`Reflection submitted by ${name} (demo seed).`)},
               '2026-04-25', ${score}, ${lit("Thoughtful work — see margin notes in class.")},
               '${instructor.id}', '2026-04-28')
       on conflict (assignment_id, student_id) do nothing`);
  }
}
console.log("Spring coursework seeded (lessons, quiz, graded papers)");

// ── Current coursework: BIB 201 at varied stages ─────────────────────────────
const stages = [
  { name: "Sarah Mitchell", lessons: 4, quizzes: [[0, 5], [1, 4]] },
  { name: "Marcus Rivera", lessons: 6, quizzes: [[0, 4], [1, 5], [2, 3]] },
  { name: "Emily Tran", lessons: 2, quizzes: [[0, 3]] },
  { name: "John Baxter", lessons: 1, quizzes: [] },
];
for (const s of stages) {
  await complete(bib201Lessons.slice(0, s.lessons), byName(s.name), "2026-07-08");
  for (const [qi, score] of s.quizzes) {
    await sql(`insert into lectern.quiz_attempts
       (quiz_id, student_id, attempt_number, answers, score, total, submitted_at)
       values ('${bib201Quizzes[qi]}', '${byName(s.name)}', 1, '{}', ${score}, 5, '2026-07-09')
       on conflict do nothing`);
  }
}
if (bib201Paper1) {
  await sql(`insert into lectern.submissions
     (assignment_id, student_id, body_text, submitted_at, score, feedback, graded_by, graded_at)
     values ('${bib201Paper1.id}', '${byName("Marcus Rivera")}',
             ${lit("Covenant thread traced Genesis→Deuteronomy (demo seed).")},
             '2026-07-10', 91, ${lit("Strong on Genesis 15; expand the Deuteronomy 30 section.")},
             '${instructor.id}', '2026-07-11')
     on conflict (assignment_id, student_id) do nothing`);
  await sql(`insert into lectern.submissions
     (assignment_id, student_id, body_text, submitted_at)
     values ('${bib201Paper1.id}', '${byName("Emily Tran")}',
             ${lit("First draft of the covenant thread paper (demo seed).")},
             '2026-07-11')
     on conflict (assignment_id, student_id) do nothing`);
}
console.log("Summer coursework seeded (varied progress, 1 graded + 1 pending paper)");

// ── Verify ───────────────────────────────────────────────────────────────────
const [counts] = await sql(`select
  (select count(*) from lectern.profiles where email like '%@demo.example.test') as demo_users,
  (select count(*) from lectern.cohorts where deleted_at is null) as cohorts,
  (select count(*) from lectern.enrollments where completed_at is not null) as completions,
  (select count(*) from lectern.submissions where score is null) as pending_grading`);
console.log(`verify: ${JSON.stringify(counts)}`);
console.log("demo students seeded (password taken from SEED_DEMO_PASSWORD)");
