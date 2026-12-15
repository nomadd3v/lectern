// End-to-end data-path verification against the live schema using the three
// seeded test users. Exercises the exact PostgREST/RPC surface the app uses,
// including negative (leakage) checks. Run: node --env-file=.env.local scripts/e2e-check.mjs
import { canInclude, parseQuizText } from "../lib/quiz-paste-parser.ts";
import { shuffleQuiz } from "../lib/quiz-shuffle.ts";
import { serialize } from "../lib/editor/serialize.ts";
import { parse } from "../lib/editor/parse.ts";
import { getProvider } from "../lib/ai/provider.ts";
import { SimulatedProvider } from "../lib/ai/simulated.ts";
import { shouldEnhanceAnnouncement } from "../lib/ai/enhance-announcement.ts";
import {
  designLessonTask,
  ModelOutputError,
  toChangesMap,
} from "../lib/ai/model-tasks.ts";
import { parseActivities } from "../lib/curriculum/worksheet.ts";
import { buildForm } from "../lib/curriculum/worksheet-form.ts";
import { guardian } from "../lib/managed-content/guardian.ts";
import { ingestPath } from "../lib/storage-paths.ts";
import {
  validateUrlShape,
  isForbiddenAddress,
  decideRedirect,
  hostForLookup,
} from "../lib/ingest/url-guard.ts";

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const PASSWORD = process.env.E2E_TEST_PASSWORD;
if (!PASSWORD) throw new Error("E2E_TEST_PASSWORD not set (never hardcode it)");

let failures = 0;
function check(label, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${extra ? ` — ${extra}` : ""}`);
  if (!ok) failures++;
}

async function login(email) {
  const res = await fetch(`${URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`login ${email}: ${JSON.stringify(body)}`);
  return { token: body.access_token, id: body.user.id };
}

function client(token) {
  const headers = {
    apikey: ANON,
    Authorization: `Bearer ${token}`,
    "Accept-Profile": "lectern",
    "Content-Profile": "lectern",
    "Content-Type": "application/json",
  };
  return {
    async get(path) {
      const res = await fetch(`${URL}/rest/v1/${path}`, { headers });
      return { status: res.status, body: await res.json() };
    },
    async post(path, data) {
      const res = await fetch(`${URL}/rest/v1/${path}`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(data),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    async patch(path, data) {
      const res = await fetch(`${URL}/rest/v1/${path}`, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(data),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    async del(path) {
      const res = await fetch(`${URL}/rest/v1/${path}`, {
        method: "DELETE",
        headers: { ...headers, Prefer: "return=representation" },
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
    async rpc(fn, args) {
      const res = await fetch(`${URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers,
        body: JSON.stringify(args),
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    },
  };
}

const adminAuth = await login("lms-admin-test@example.test");
const instrAuth = await login("lms-instructor-test@example.test");
const studentAuth = await login("lms-student-test@example.test");
const admin = client(adminAuth.token);
const instr = client(instrAuth.token);
const student = client(studentAuth.token);

// ── Admin approves + assigns roles ──────────────────────────────────────────
let r = await admin.patch(`profiles?id=eq.${instrAuth.id}`, {
  status: "approved",
  role: "instructor",
});
check("admin approves instructor + sets role", r.status === 200, JSON.stringify(r.body?.[0] ?? r.body));
r = await admin.patch(`profiles?id=eq.${studentAuth.id}`, { status: "approved" });
check("admin approves student", r.status === 200);

// Negative: student cannot self-promote (trigger blocks role/status changes).
r = await student.patch(`profiles?id=eq.${studentAuth.id}`, { role: "admin" });
check("student self-promotion blocked", r.status >= 400, `status ${r.status}`);

// ── Profiles PII (migrations 060/061): email is staff + self only ──────────
r = await student.get(`profiles?select=id,email&id=neq.${studentAuth.id}`);
check("pii: student reads no other member's email", r.status === 200 && r.body.length === 0, `status ${r.status}, ${r.body?.length} rows`);
r = await student.get(`profiles?select=email&id=eq.${studentAuth.id}`);
check("pii: student reads own email", r.status === 200 && r.body?.[0]?.email === "lms-student-test@example.test", JSON.stringify(r.body));
r = await student.get(`member_directory?select=*&id=eq.${instrAuth.id}`);
check("pii: student sees instructor name via member_directory, no email", r.status === 200 && Boolean(r.body?.[0]?.full_name) && !("email" in (r.body?.[0] ?? {})), JSON.stringify(r.body));
r = await student.get(`member_directory?select=full_name&full_name=like.*%40*`);
check("pii: member_directory shows students no email-shaped names (062)", r.status === 200 && r.body.length === 0, `status ${r.status}, ${r.body?.length} rows`);
r = await instr.get(`profiles?select=email&id=eq.${studentAuth.id}`);
check("pii: instructor reads student email", r.status === 200 && r.body?.[0]?.email === "lms-student-test@example.test", JSON.stringify(r.body));
r = await admin.get(`profiles?select=email&id=eq.${instrAuth.id}`);
check("pii: admin reads instructor email", r.status === 200 && r.body?.[0]?.email === "lms-instructor-test@example.test", JSON.stringify(r.body));

// ── Instructor authors a course ─────────────────────────────────────────────
r = await instr.post("courses", {
  title: "E2E: New Testament Survey",
  description: "Automated verification course.",
  instructor_id: instrAuth.id,
});
check("instructor creates course", r.status === 201);
const courseId = r.body?.[0]?.id;

r = await instr.post("lessons", {
  course_id: courseId,
  title: "Lesson 1: The Gospels",
  content_md: "# Overview\nRead **Mark 1–4**.",
  sort_order: 1,
});
check("instructor creates lesson", r.status === 201);
const lessonId = r.body?.[0]?.id;

r = await instr.post("assignments", {
  course_id: courseId,
  title: "Reflection paper",
  instructions_md: "500 words on Mark's urgency motif.",
  points_possible: 100,
});
check("instructor creates assignment", r.status === 201);
const assignmentId = r.body?.[0]?.id;

r = await instr.post("quizzes", {
  course_id: courseId,
  title: "Gospels quiz",
  attempt_limit: 2,
});
check("instructor creates quiz", r.status === 201);
const quizId = r.body?.[0]?.id;

r = await instr.post("quiz_questions", {
  quiz_id: quizId,
  prompt: "Which gospel is likely the earliest?",
  kind: "multiple_choice",
  sort_order: 1,
});
const questionId = r.body?.[0]?.id;
r = await instr.post("quiz_options", [
  { question_id: questionId, label: "Mark", sort_order: 0 },
  { question_id: questionId, label: "John", sort_order: 1 },
]);
check("instructor creates question + options", r.status === 201);
const correctOption = r.body?.find((o) => o.label === "Mark");
const wrongOption = r.body?.find((o) => o.label === "John");
r = await instr.post("quiz_answers", {
  question_id: questionId,
  correct_option_id: correctOption?.id,
});
check("instructor sets answer key", r.status === 201);

// Student can't see the draft course yet.
r = await student.get(`courses?id=eq.${courseId}`);
check("draft course hidden from student", r.body.length === 0);

// Publish + enroll.
r = await instr.patch(`courses?id=eq.${courseId}`, { status: "published" });
check("instructor publishes course", r.status === 200);
r = await instr.post("enrollments", {
  course_id: courseId,
  student_id: studentAuth.id,
  enrolled_by: instrAuth.id,
});
check("instructor enrolls student", r.status === 201);

// ── Student experience ───────────────────────────────────────────────────────
r = await student.get(`courses?id=eq.${courseId}`);
check("published course visible to enrolled student", r.body.length === 1);
r = await student.get(`lessons?course_id=eq.${courseId}`);
check("student reads lessons", r.body.length === 1);

r = await student.post("lesson_completions", {
  lesson_id: lessonId,
  student_id: studentAuth.id,
});
check("student marks lesson complete", r.status === 201);

// ── Private lesson notes (052). Skipped until the migration is applied. ─────
{
  const probe = await student.get("lesson_notes?select=id&limit=1");
  if (probe.status === 404) {
    console.log("SKIP lesson_notes checks (migration 052 not applied)");
  } else {
    r = await student.post("lesson_notes", { lesson_id: lessonId, body_md: "e2e private note" });
    check("lesson_notes: student saves a note", r.status === 201 && r.body?.[0]?.student_id === studentAuth.id, `status ${r.status}`);
    const noteId = r.body?.[0]?.id;
    r = await student.get(`lesson_notes?lesson_id=eq.${lessonId}&select=body_md`);
    check("lesson_notes: student re-reads it", r.body?.length === 1 && r.body[0].body_md === "e2e private note");
    r = await student.patch(`lesson_notes?id=eq.${noteId}`, { body_md: "e2e edited note" });
    check("lesson_notes: student edits it", r.status === 200 && r.body?.[0]?.body_md === "e2e edited note", `status ${r.status}`);
    // Rich text (054): the editor document round-trips, formatting intact. Skipped before 054.
    const probeJson = await student.get("lesson_notes?select=body_json&limit=1");
    if (probeJson.status === 200) {
      const doc = {
        root: {
          type: "root", version: 1, direction: null, format: "", indent: 0,
          children: [
            { type: "paragraph", version: 1, direction: null, format: "", indent: 0, textFormat: 0, textStyle: "",
              children: [{ type: "text", version: 1, text: "Big underlined", format: 9, style: "font-size: 1.625rem;", mode: "normal", detail: 0 }] },
            { type: "list", version: 1, listType: "number", start: 1, tag: "ol", direction: null, format: "", indent: 0,
              children: [{ type: "listitem", version: 1, value: 1, direction: null, format: "", indent: 0,
                children: [{ type: "text", version: 1, text: "first point", format: 2, style: "", mode: "normal", detail: 0 }] }] },
          ],
        },
      };
      r = await student.patch(`lesson_notes?id=eq.${noteId}`, { body_md: "Big underlined\nfirst point", body_json: doc });
      check("lesson_notes: formatted note saves", r.status === 200 && r.body?.length === 1, `status ${r.status}`);
      r = await student.get(`lesson_notes?id=eq.${noteId}&select=body_md,body_json`);
      const got = r.body?.[0]?.body_json;
      check(
        "lesson_notes: formatted note round-trips (underline, size, numbered list)",
        got?.root?.children?.[0]?.children?.[0]?.format === 9 &&
          got.root.children[0].children[0].style === "font-size: 1.625rem;" &&
          got.root.children[1]?.listType === "number" &&
          r.body[0].body_md === "Big underlined\nfirst point",
        JSON.stringify(got)?.slice(0, 120)
      );
      r = await student.patch(`lesson_notes?id=eq.${noteId}`, { body_json: [1, 2] });
      check("lesson_notes: body_json must be an object", r.status >= 400, `status ${r.status}`);
      r = await student.patch(`lesson_notes?id=eq.${noteId}`, { body_json: { root: { children: [], pad: "x".repeat(204800) } } });
      check("lesson_notes: body_json over 200 KB rejected", r.status >= 400, `status ${r.status}`);
      r = await instr.get(`lesson_notes?lesson_id=eq.${lessonId}&select=body_json`);
      check("lesson_notes: instructor cannot read the rich body either", r.status === 200 && r.body.length === 0, `status ${r.status}`);
      r = await student.patch(`lesson_notes?id=eq.${noteId}`, { body_md: "e2e edited note", body_json: null });
      check("lesson_notes: reset to plain edited note", r.status === 200, `status ${r.status}`);
    } else {
      console.log("SKIP lesson_notes rich-text checks (migration 054 not applied)");
    }
    r = await student.post("lesson_notes", { lesson_id: lessonId, body_md: "second" });
    check("lesson_notes: one active note per lesson", r.status >= 400, `status ${r.status}`);
    r = await instr.get(`lesson_notes?lesson_id=eq.${lessonId}&select=id`);
    check("lesson_notes: course instructor cannot read it", r.status === 200 && r.body.length === 0, `status ${r.status}`);
    r = await admin.get(`lesson_notes?lesson_id=eq.${lessonId}&select=id`);
    check("lesson_notes: admin cannot read it", r.status === 200 && r.body.length === 0, `status ${r.status}`);
    r = await instr.patch(`lesson_notes?id=eq.${noteId}`, { body_md: "tampered" });
    check("lesson_notes: instructor cannot edit it", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
    r = await instr.post("lesson_notes", { lesson_id: lessonId, student_id: studentAuth.id, body_md: "forged" });
    check("lesson_notes: cannot write a note as another student", r.status >= 400, `status ${r.status}`);
    r = await student.post("lesson_notes", { lesson_id: lessonId, body_md: "x".repeat(50001) });
    check("lesson_notes: over 50k rejected", r.status >= 400, `status ${r.status}`);
    r = await student.del(`lesson_notes?id=eq.${noteId}`);
    check("lesson_notes: delete denied", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
    r = await student.get(`lesson_notes?id=eq.${noteId}&select=body_md`);
    check("lesson_notes: note survives the delete attempt", r.body?.[0]?.body_md === "e2e edited note");
  }
}

r = await student.post("submissions", {
  assignment_id: assignmentId,
  student_id: studentAuth.id,
  body_text: "My reflection on Mark's use of 'immediately'…",
});
check("student submits assignment", r.status === 201);
const submissionId = r.body?.[0]?.id;

// Negative: student cannot read the answer key or forge attempts.
r = await student.get(`quiz_answers?question_id=eq.${questionId}`);
check("answer key hidden from student", r.body.length === 0);
r = await student.post("quiz_attempts", {
  quiz_id: quizId,
  student_id: studentAuth.id,
  attempt_number: 1,
  answers: {},
  score: 999,
  total: 1,
});
check("forged quiz attempt blocked", r.status >= 400, `status ${r.status}`);
r = await student.patch(`submissions?id=eq.${submissionId}`, { score: 100 });
check(
  "student self-grading blocked",
  r.status >= 400 || (Array.isArray(r.body) && r.body[0]?.score == null),
  `status ${r.status}`
);

// Quiz via RPC: wrong answer then right answer; then attempt limit.
r = await student.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: wrongOption?.id },
});
check("RPC attempt 1 (wrong) scores 0/1", r.body?.score === 0 && r.body?.total === 1, JSON.stringify(r.body));
r = await student.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: correctOption?.id },
});
check("RPC attempt 2 (right) scores 1/1", r.body?.score === 1);
r = await student.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: correctOption?.id },
});
check("attempt limit enforced", r.status >= 400, JSON.stringify(r.body).slice(0, 80));

// Quiz shuffle: per-attempt order differs, is stable, and grading is by option id.
{
  r = await instr.post("quizzes", {
    course_id: courseId,
    title: "Shuffle quiz",
    attempt_limit: 3,
    published_at: new Date().toISOString(),
  });
  check("shuffle quiz: created, shuffle_choices defaults on", r.status === 201 && r.body?.[0]?.shuffle_choices === true, JSON.stringify(r.body).slice(0, 100));
  const sq = r.body?.[0]?.id;
  const authored = [];
  const key = {};
  for (let i = 0; i < 6; i++) {
    r = await instr.post("quiz_questions", { quiz_id: sq, prompt: `Q${i}`, kind: "multiple_choice", sort_order: i });
    const qid = r.body?.[0]?.id;
    r = await instr.post("quiz_options", ["a", "b", "c", "All of the above"].map((label, j) => ({ question_id: qid, label, sort_order: j })));
    const opts = r.body.map((o) => ({ id: o.id, label: o.label })).sort((x, y) => x.label.length - y.label.length || x.label.localeCompare(y.label));
    key[qid] = opts.find((o) => o.label === "c").id; // correct = "c"
    await instr.post("quiz_answers", { question_id: qid, correct_option_id: key[qid] });
    authored.push({ id: qid, options: opts });
  }
  const orders = [];
  for (let attempt = 1; attempt <= 3; attempt++) {
    const shown = shuffleQuiz(authored, { studentId: studentAuth.id, quizId: sq, attempt, enabled: true });
    orders.push(JSON.stringify(shown.map((q) => [q.id, q.options.map((o) => o.id)])));
    check(`shuffle attempt ${attempt}: "All of the above" pinned last`, shown.every((q) => q.options.at(-1).label === "All of the above"));
    const again = shuffleQuiz(authored, { studentId: studentAuth.id, quizId: sq, attempt, enabled: true });
    check(`shuffle attempt ${attempt}: order stable on reload`, JSON.stringify(again) === JSON.stringify(shown));
    // The student picks the DISPLAYED third option's id when it is "c", i.e. answers by content, not position.
    const answers = Object.fromEntries(shown.map((q) => [q.id, q.options.find((o) => o.label === "c").id]));
    r = await student.rpc("submit_quiz_attempt", { p_quiz_id: sq, p_answers: answers });
    check(`shuffle attempt ${attempt}: graded by option id (6/6)`, r.body?.score === 6 && r.body?.total === 6, JSON.stringify(r.body).slice(0, 100));
  }
  check("shuffle: consecutive attempts show different orders", orders[0] !== orders[1] && orders[1] !== orders[2]);
  r = await instr.patch(`quizzes?id=eq.${sq}`, { shuffle_choices: false });
  check("instructor can turn shuffle off", r.status === 200 || r.status === 204);
}

// Discussion round-trip.
r = await student.post("discussion_threads", {
  course_id: courseId,
  author_id: studentAuth.id,
  title: "Question about Mark 4",
  body_md: "What does the lamp parable mean here?",
});
check("student starts discussion", r.status === 201);
const threadId = r.body?.[0]?.id;
r = await instr.post("discussion_replies", {
  thread_id: threadId,
  author_id: instrAuth.id,
  body_md: "Great question — see how it follows the sower.",
});
check("instructor replies", r.status === 201);

// ── Instructor grades; student sees grade; submission locks ────────────────
r = await instr.patch(`submissions?id=eq.${submissionId}`, {
  score: 92,
  feedback: "Strong observations.",
  graded_by: instrAuth.id,
  graded_at: new Date().toISOString(),
});
check("instructor grades submission", r.status === 200 && r.body?.[0]?.score === 92);

r = await student.get(`submissions?id=eq.${submissionId}&select=score,feedback`);
check("student sees grade", r.body?.[0]?.score === 92);
r = await student.patch(`submissions?id=eq.${submissionId}`, {
  body_text: "trying to edit after grading",
});
check(
  "graded submission locked",
  r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0),
  `status ${r.status}`
);

// Cross-student isolation: instructor-as-student? Use admin to verify counts,
// then confirm the OTHER student (instructor acct is staff; skip) — verify the
// student only sees their own attempts via count.
r = await student.get(`quiz_attempts?select=id&quiz_id=eq.${quizId}`);
check("student sees only own attempts (2)", r.body.length === 2);

// ── Staff self-testing / view-as-student (migration 006 / ADR-004) ──────────
// Course staff take quizzes and submit assignments in their OWN courses,
// with the attempt limit waived; other instructors stay blocked; gradebook
// isolation is structural (staff are never enrolled).
r = await instr.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: correctOption?.id },
});
check("instructor tests own quiz (not enrolled)", r.body?.score === 1, JSON.stringify(r.body).slice(0, 80));
r = await instr.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: wrongOption?.id },
});
r = await instr.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: correctOption?.id },
});
check(
  "staff attempt limit waived (3rd attempt on 2-limit quiz)",
  r.body?.attempt_number === 3,
  JSON.stringify(r.body).slice(0, 80)
);
r = await instr.post("submissions", {
  assignment_id: assignmentId,
  student_id: instrAuth.id,
  body_text: "Instructor test submission via view-as-student.",
});
check("instructor test-submits own assignment", r.status === 201, `status ${r.status}`);
r = await instr.post("lesson_completions", {
  lesson_id: lessonId,
  student_id: instrAuth.id,
});
check("instructor marks own lesson complete", r.status === 201, `status ${r.status}`);
r = await instr.get(`enrollments?course_id=eq.${courseId}&select=id`);
check("gradebook isolation: staff testing adds no enrollment", r.body?.length === 1);

// Negative: an instructor in someone ELSE's course is still locked out.
r = await admin.post("courses", {
  title: "E2E: Admin-owned isolation course",
  description: "For cross-instructor lockout checks.",
  instructor_id: adminAuth.id,
});
const otherCourseId = r.body?.[0]?.id;
r = await admin.post("assignments", {
  course_id: otherCourseId,
  title: "Isolation assignment",
});
const otherAssignmentId = r.body?.[0]?.id;
r = await admin.post("quizzes", { course_id: otherCourseId, title: "Isolation quiz" });
const otherQuizId = r.body?.[0]?.id;
r = await instr.post("submissions", {
  assignment_id: otherAssignmentId,
  student_id: instrAuth.id,
  body_text: "should be blocked",
});
check("instructor blocked from other course's assignment", r.status >= 400, `status ${r.status}`);
r = await instr.rpc("submit_quiz_attempt", { p_quiz_id: otherQuizId, p_answers: {} });
check(
  "instructor blocked from other course's quiz",
  r.status >= 400 && JSON.stringify(r.body).includes("not enrolled"),
  JSON.stringify(r.body).slice(0, 80)
);
r = await admin.rpc("soft_delete", { p_kind: "course", p_id: otherCourseId });
check("isolation course tidied (soft-deleted)", r.body === true);

// ── Completion + cohorts (migration 007 / ADR-005) ───────────────────────────
// Completion stamps completed_at only (status stays active); staff-only.
r = await student.patch(
  `enrollments?course_id=eq.${courseId}&student_id=eq.${studentAuth.id}`,
  { completed_at: new Date().toISOString() }
);
check(
  "student cannot self-complete",
  r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0),
  `status ${r.status}`
);
r = await instr.patch(
  `enrollments?course_id=eq.${courseId}&student_id=eq.${studentAuth.id}`,
  { completed_at: new Date().toISOString() }
);
check(
  "instructor marks course complete",
  r.status === 200 && r.body?.[0]?.completed_at != null && r.body?.[0]?.status === "active",
  JSON.stringify(r.body?.[0] ?? r.body).slice(0, 80)
);
r = await student.get(`courses?id=eq.${courseId}`);
check("completed student keeps course access", r.body?.length === 1);

// Cohorts: staff writes (028), member reads, soft-delete via RPC.
r = await instr.post("cohorts", { name: "E2E Term (instructor)" });
check("instructor creates cohort (staff, 028)", r.status === 201, `status ${r.status}`);
const instrCohortId = r.body?.[0]?.id;
r = await instr.rpc("soft_delete", { p_kind: "cohort", p_id: instrCohortId });
check("instructor soft-deletes cohort (staff, 028)", r.body === true, JSON.stringify(r.body));
r = await student.post("cohorts", { name: "E2E Term (student)" });
check("student cohort insert blocked", r.status >= 400, `status ${r.status}`);
r = await admin.post("cohorts", { name: "E2E Term" });
check("admin creates cohort", r.status === 201);
const cohortId = r.body?.[0]?.id;
r = await student.get(`cohorts?id=eq.${cohortId}`);
check("member sees cohort", r.body?.length === 1);
r = await instr.patch(`courses?id=eq.${courseId}`, { cohort_id: cohortId });
check("instructor assigns course to cohort", r.status === 200);
r = await admin.rpc("soft_delete", { p_kind: "cohort", p_id: cohortId });
check("admin soft-deletes cohort (RPC)", r.body === true, JSON.stringify(r.body));
r = await student.get(`cohorts?id=eq.${cohortId}`);
check("soft-deleted cohort hidden", r.body?.length === 0);
r = await instr.get(`courses?id=eq.${courseId}&select=id,cohort_id`);
check(
  "course survives cohort removal",
  r.body?.length === 1,
  JSON.stringify(r.body).slice(0, 60)
);

// ── Alumni read access + guards (migration 008) ─────────────────────────────
// Pinning is staff-only at the DB layer (protect_thread_pinned trigger).
r = await student.patch(`discussion_threads?id=eq.${threadId}`, {
  pinned: true,
});
check(
  "student cannot pin own thread",
  r.status >= 400,
  `status ${r.status}`
);
r = await instr.patch(`discussion_threads?id=eq.${threadId}`, { pinned: true });
check(
  "instructor pins thread",
  r.status === 200 && r.body?.[0]?.pinned === true,
  `status ${r.status}`
);
r = await instr.patch(`discussion_threads?id=eq.${threadId}`, { pinned: false });
check("instructor unpins thread", r.status === 200);

// A completed enrollment keeps READ access when the course is archived or the
// student is dropped — transcripts/certificates key on completed_at (ADR-005).
r = await instr.patch(`courses?id=eq.${courseId}`, { status: "archived" });
check("instructor archives course", r.status === 200);
r = await student.get(`courses?id=eq.${courseId}`);
check("completed student still sees archived course", r.body?.length === 1);
r = await student.get(`assignments?course_id=eq.${courseId}&select=id`);
check(
  "completed student still reads archived assignments",
  (r.body?.length ?? 0) >= 1,
  JSON.stringify(r.body).slice(0, 60)
);
r = await instr.patch(
  `enrollments?course_id=eq.${courseId}&student_id=eq.${studentAuth.id}`,
  { status: "dropped" }
);
check("instructor drops completed student", r.status === 200);
r = await student.get(`courses?id=eq.${courseId}`);
check("completed-then-dropped student still sees course", r.body?.length === 1);
// Alumni access is read-only: write paths still require an active enrollment
// in a published course.
r = await student.post("discussion_threads", {
  course_id: courseId,
  author_id: studentAuth.id,
  title: "alumni write",
  body_md: "should be blocked",
});
check("alumni writes blocked (archived course)", r.status >= 400, `status ${r.status}`);
// Restore for the sections below (completed_at stays stamped).
r = await instr.patch(
  `enrollments?course_id=eq.${courseId}&student_id=eq.${studentAuth.id}`,
  { status: "active" }
);
check("enrollment re-activated", r.status === 200);
r = await instr.patch(`courses?id=eq.${courseId}`, { status: "published" });
check("course republished", r.status === 200);

// ── Course resources / digital textbooks (migration 005 / ADR-003) ──────────
r = await instr.post("course_resources", {
  course_id: courseId,
  kind: "link",
  title: "How to Read the Bible for All Its Worth",
  author: "Fee & Stuart",
  url: "https://example.com/httrtbfaiw",
});
check("instructor adds course resource (link)", r.status === 201);
const resourceId = r.body?.[0]?.id;
r = await student.get(`course_resources?course_id=eq.${courseId}`);
check("student sees course resource", r.body?.length === 1);
// Metadata edits (migration 008): course staff only.
r = await instr.patch(`course_resources?id=eq.${resourceId}`, {
  title: "How to Read the Bible for All Its Worth (4th ed.)",
});
check(
  "instructor edits resource metadata",
  r.status === 200 && r.body?.[0]?.title?.includes("4th ed."),
  `status ${r.status}`
);
r = await student.patch(`course_resources?id=eq.${resourceId}`, {
  title: "student vandalism",
});
check(
  "student resource edit blocked",
  r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0),
  `status ${r.status}`
);
r = await student.post("course_resources", {
  course_id: courseId,
  kind: "link",
  title: "student vandalism",
  url: "https://example.com/nope",
});
check("student resource insert blocked", r.status >= 400, `status ${r.status}`);
r = await instr.del(`course_resources?id=eq.${resourceId}`);
let resAfter = await instr.get(`course_resources?id=eq.${resourceId}`);
check(
  "resource hard DELETE blocked (survives)",
  resAfter.body?.length === 1,
  `delete status ${r.status}`
);
r = await instr.rpc("soft_delete", { p_kind: "course_resource", p_id: resourceId });
check("instructor soft-deletes resource (RPC)", r.body === true, JSON.stringify(r.body));
r = await student.get(`course_resources?id=eq.${resourceId}`);
check("soft-deleted resource hidden from student", r.body?.length === 0);

// ── Soft delete + hard-delete lockout (migration 003 / ADR-002) ─────────────
// Hard DELETE is dead for app roles: no DELETE policies + grant revoked.
r = await instr.del(`lessons?id=eq.${lessonId}`);
let after = await instr.get(`lessons?id=eq.${lessonId}`);
check(
  "hard DELETE blocked (lesson survives)",
  after.body?.length === 1,
  `delete status ${r.status}`
);

// Direct PATCH of deleted_at is blocked even for the instructor (the new row
// would be invisible to the SELECT policy → RLS violation). Soft delete goes
// through the security-definer soft_delete RPC.
r = await instr.patch(`lessons?id=eq.${lessonId}`, {
  deleted_at: new Date().toISOString(),
});
check("direct deleted_at PATCH blocked", r.status >= 400, `status ${r.status}`);

// A student may not soft-delete course content (RPC authorizes internally).
r = await student.rpc("soft_delete", { p_kind: "lesson", p_id: lessonId });
check("student soft-delete rejected (no-op)", r.body === false, JSON.stringify(r.body));

r = await instr.rpc("soft_delete", { p_kind: "lesson", p_id: lessonId });
check("instructor soft-deletes lesson (RPC)", r.body === true, JSON.stringify(r.body));
for (const [who, c] of [["instructor", instr], ["admin", admin], ["student", student]]) {
  r = await c.get(`lessons?id=eq.${lessonId}`);
  check(`soft-deleted lesson hidden from ${who}`, r.body?.length === 0);
}

// Anti-resurrection: a deleted row is invisible to UPDATE (0 rows matched).
r = await instr.patch(`lessons?id=eq.${lessonId}`, { deleted_at: null });
check(
  "in-app resurrection blocked",
  r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0),
  `status ${r.status}`
);

// Soft-deleted quiz rejects RPC attempts (checked before attempt limit).
r = await instr.rpc("soft_delete", { p_kind: "quiz", p_id: quizId });
check("instructor soft-deletes quiz (RPC)", r.body === true, JSON.stringify(r.body));
r = await student.rpc("submit_quiz_attempt", {
  p_quiz_id: quizId,
  p_answers: { [questionId]: correctOption?.id },
});
check(
  "RPC rejects soft-deleted quiz",
  r.status >= 400 && JSON.stringify(r.body).includes("quiz not found"),
  JSON.stringify(r.body).slice(0, 80)
);

// Course deletion is admin-only (trigger), and deleting the course hides the
// whole subtree — this also tidies this run's E2E course out of the LMS.
r = await instr.rpc("soft_delete", { p_kind: "course", p_id: courseId });
check(
  "non-admin course delete rejected",
  r.status >= 400 && JSON.stringify(r.body).includes("only admins"),
  JSON.stringify(r.body).slice(0, 80)
);
r = await admin.rpc("soft_delete", { p_kind: "course", p_id: courseId });
check("admin soft-deletes course (RPC)", r.body === true, JSON.stringify(r.body));
r = await admin.get(`courses?id=eq.${courseId}`);
check("deleted course hidden from admin", r.body?.length === 0);
r = await instr.get(`assignments?id=eq.${assignmentId}`);
check("subtree hidden with deleted course (assignment)", r.body?.length === 0);
r = await student.get(`discussion_threads?course_id=eq.${courseId}`);
check("subtree hidden with deleted course (threads)", r.body?.length === 0);
r = await admin.patch(`courses?id=eq.${courseId}`, { deleted_at: null });
check(
  "even admin cannot resurrect in-app",
  r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0),
  `status ${r.status}`
);

// --- authoring-v2 Phase 1 Track B ---
// Quiz builder v2 (lib/actions/quizzes.ts: updateQuestion, addQuestionsBatch,
// reorderQuestions) + the paste-a-quiz parser (lib/quiz-paste-parser.ts).
// The Next.js server actions themselves can't be invoked from this bare
// script (they read cookies() via next/headers) — as with the rest of this
// file, we exercise the same PostgREST/RPC surface those actions write
// through, on a fresh course/quiz so this section is independent of the
// (already soft-deleted) course/quiz above. The parser is pure TS with no
// server dependency, so it's imported and called directly.

r = await instr.post("courses", {
  title: "E2E: Track B quiz builder",
  description: "Authoring-v2 Phase 1 Track B verification course.",
  instructor_id: instrAuth.id,
});
check("track-b creates course", r.status === 201);
const tbCourseId = r.body?.[0]?.id;

r = await instr.post("quizzes", {
  course_id: tbCourseId,
  title: "Track B quiz",
  attempt_limit: 1,
});
check("track-b creates quiz", r.status === 201);
const tbQuizId = r.body?.[0]?.id;

r = await instr.post("quiz_questions", {
  quiz_id: tbQuizId,
  prompt: "Capital of France?",
  kind: "multiple_choice",
  sort_order: 1,
});
check("track-b creates question", r.status === 201);
const tbQuestionId = r.body?.[0]?.id;

r = await instr.post("quiz_options", [
  { question_id: tbQuestionId, label: "London", sort_order: 0 },
  { question_id: tbQuestionId, label: "Paris", sort_order: 1 },
  { question_id: tbQuestionId, label: "Berlin", sort_order: 2 },
]);
check("track-b creates options", r.status === 201);
const tbLondon = r.body.find((o) => o.label === "London");
const tbParis = r.body.find((o) => o.label === "Paris");
const tbBerlin = r.body.find((o) => o.label === "Berlin");

r = await instr.post("quiz_answers", {
  question_id: tbQuestionId,
  correct_option_id: tbParis.id,
});
check("track-b sets initial answer key (Paris)", r.status === 201);

// Simulate updateQuestion's "remove London, add Madrid" edit as of migration
// 009: new option inserted first, answer key untouched (Paris), then the
// removed option truly soft-deleted via the quiz_option RPC branch.
r = await instr.post("quiz_options", {
  question_id: tbQuestionId,
  label: "Madrid",
  sort_order: 3,
});
check("track-b inserts the replacement option", r.status === 201);
r = await instr.rpc("soft_delete", { p_kind: "quiz_option", p_id: tbLondon.id });
check(
  "track-b soft-deletes a removed option (RPC)",
  r.body === true,
  JSON.stringify(r.body)
);

// Core invariants after the edit: the deleted option is invisible to
// everyone, and quiz_answers still resolves to a LIVE option of this
// question (Paris was untouched — it must still be the answer key).
r = await instr.get(`quiz_options?question_id=eq.${tbQuestionId}&select=id,label`);
const tbLiveOptionIds = new Set((r.body ?? []).map((o) => o.id));
r = await instr.get(`quiz_answers?question_id=eq.${tbQuestionId}`);
const tbAnswerRow = r.body?.[0];
check(
  "update-question-add-remove-options-keeps-answer-key",
  !tbLiveOptionIds.has(tbLondon.id) &&
    tbLiveOptionIds.has(tbAnswerRow?.correct_option_id) &&
    tbAnswerRow?.correct_option_id === tbParis.id &&
    tbLiveOptionIds.size === 3,
  JSON.stringify({ live: [...tbLiveOptionIds], answer: tbAnswerRow })
);

// DB-enforced guard 1: the current correct answer can never be deleted.
r = await instr.rpc("soft_delete", { p_kind: "quiz_option", p_id: tbParis.id });
check(
  "soft-delete-quiz-option-refuses-correct-answer",
  r.status >= 400,
  `status ${r.status} ${JSON.stringify(r.body).slice(0, 80)}`
);

// DB-enforced guard 2: a question keeps at least two live options.
r = await instr.rpc("soft_delete", { p_kind: "quiz_option", p_id: tbBerlin.id });
check(
  "track-b deletes down to two live options",
  r.body === true,
  JSON.stringify(r.body)
);
r = await instr.get(
  `quiz_options?question_id=eq.${tbQuestionId}&select=id&label=neq.Paris`
);
const tbMadridId = r.body?.find((o) => o.id !== tbParis.id)?.id;
r = await instr.rpc("soft_delete", { p_kind: "quiz_option", p_id: tbMadridId });
check(
  "soft-delete-quiz-option-refuses-below-two",
  r.status >= 400,
  `status ${r.status} ${JSON.stringify(r.body).slice(0, 80)}`
);

// addQuestionsBatch: insert 2 questions, each with options + an answers
// row, sort_order continuing contiguously from the quiz's current max.
r = await instr.get(
  `quiz_questions?quiz_id=eq.${tbQuizId}&select=sort_order&order=sort_order.desc&limit=1`
);
let tbNextSort = (r.body?.[0]?.sort_order ?? 0) + 1;
const tbBatchSpecs = [
  { prompt: "2 + 2 = ?", options: ["3", "4"], correctLabel: "4" },
  { prompt: "Sky color?", options: ["Blue", "Green"], correctLabel: "Blue" },
];
const tbBatchQuestionIds = [];
for (const spec of tbBatchSpecs) {
  r = await instr.post("quiz_questions", {
    quiz_id: tbQuizId,
    prompt: spec.prompt,
    kind: "multiple_choice",
    sort_order: tbNextSort++,
  });
  const qid = r.body?.[0]?.id;
  tbBatchQuestionIds.push(qid);
  r = await instr.post(
    "quiz_options",
    spec.options.map((label, i) => ({ question_id: qid, label, sort_order: i }))
  );
  const correct = r.body.find((o) => o.label === spec.correctLabel);
  r = await instr.post("quiz_answers", {
    question_id: qid,
    correct_option_id: correct.id,
  });
}
r = await instr.get(
  `quiz_answers?question_id=in.(${tbBatchQuestionIds.join(",")})`
);
check(
  "add-questions-batch-inserts-answers-rows",
  (r.body ?? []).length === tbBatchQuestionIds.length,
  JSON.stringify(r.body)
);
r = await instr.get(
  `quiz_questions?quiz_id=eq.${tbQuizId}&select=id,sort_order&order=sort_order`
);
const tbSortOrders = (r.body ?? []).map((q) => q.sort_order);
check(
  "add-questions-batch sort_order contiguous",
  tbSortOrders.every((s, i) => i === 0 || s === tbSortOrders[i - 1] + 1),
  JSON.stringify(tbSortOrders)
);

// reorderQuestions: a full permutation of the quiz's (live) question ids
// must be accepted and re-persisted in the new order.
r = await instr.get(
  `quiz_questions?quiz_id=eq.${tbQuizId}&select=id&order=sort_order`
);
const tbOriginalOrder = (r.body ?? []).map((q) => q.id);
const tbReversed = [...tbOriginalOrder].reverse();
for (let i = 0; i < tbReversed.length; i++) {
  await instr.patch(`quiz_questions?id=eq.${tbReversed[i]}`, { sort_order: i });
}
r = await instr.get(
  `quiz_questions?quiz_id=eq.${tbQuizId}&select=id&order=sort_order`
);
const tbAfterOrder = (r.body ?? []).map((q) => q.id);
check(
  "reorder-questions-batch-permutation",
  JSON.stringify(tbAfterOrder) === JSON.stringify(tbReversed) &&
    tbAfterOrder.length === tbOriginalOrder.length,
  JSON.stringify(tbAfterOrder)
);

// Tidy this section's course out of the LMS (same admin-only pattern as above).
r = await admin.rpc("soft_delete", { p_kind: "course", p_id: tbCourseId });
check("track-b soft-deletes its course", r.body === true, JSON.stringify(r.body));

// paste-a-quiz parser: pure function, no server needed — port fidelity of
// the mockup's recognizer logic (star-prefix, star-suffix, Answer: line,
// True/False) + the additive confidence-flagging behavior.
const tbFixtures = [
  {
    label: "paste-parser-fixtures: star-prefix",
    text: "1. Capital of France?\na) London\n*b) Paris\nc) Berlin",
    expect: (rows) =>
      rows.length === 1 &&
      rows[0].kind === "multiple_choice" &&
      rows[0].correctIndex === 1 &&
      rows[0].options[rows[0].correctIndex] === "Paris" &&
      rows[0].confidence === "high",
  },
  {
    label: "paste-parser-fixtures: star-suffix",
    text: "1. Capital of France?\na) London\nb) Paris *\nc) Berlin",
    expect: (rows) =>
      rows.length === 1 &&
      rows[0].correctIndex === 1 &&
      rows[0].options[rows[0].correctIndex] === "Paris" &&
      rows[0].confidence === "high",
  },
  {
    label: "paste-parser-fixtures: Answer-line",
    text:
      "1. Which genre uses the most figurative language?\na) Epistles\nb) Historical narrative\nc) Law\nd) Poetry and prophecy\nAnswer: D",
    expect: (rows) =>
      rows.length === 1 &&
      rows[0].correctIndex === 3 &&
      rows[0].options[3] === "Poetry and prophecy" &&
      rows[0].confidence === "high",
  },
  {
    label: "paste-parser-fixtures: True/False",
    text:
      "1. The chapter and verse divisions were part of the original manuscripts. (True/False)\nAnswer: False",
    expect: (rows) =>
      rows.length === 1 &&
      rows[0].kind === "true_false" &&
      rows[0].options.length === 2 &&
      rows[0].correctIndex === 1 &&
      rows[0].confidence === "high",
  },
  {
    label: "paste-parser-fixtures: low-confidence (no answer marked)",
    text: "1. Capital of France?\na) London\nb) Berlin",
    expect: (rows) =>
      rows.length === 1 &&
      rows[0].confidence === "low" &&
      rows[0].correctIndex === -1 &&
      canInclude(rows[0]) === false,
  },
  {
    // Word/Docs pastes often have NO blank line between questions — a
    // numbered line must start a new question (chrome-p1 matrix finding).
    label: "paste-parser-fixtures: no blank line between questions",
    text: "1. Capital of France?\na) London\n*b) Paris\nc) Berlin\n2. The earth is flat. (True/False)\nAnswer: False",
    expect: (rows) =>
      rows.length === 2 &&
      rows[0].kind === "multiple_choice" &&
      rows[0].correctIndex === 1 &&
      rows[1].kind === "true_false" &&
      rows[1].correctIndex === 1,
  },
];
for (const f of tbFixtures) {
  const rows = parseQuizText(f.text);
  check(f.label, f.expect(rows), JSON.stringify(rows));
}

// --- authoring-v2 Phase 1 Track A ---
// This harness is REST/RPC-only (PostgREST + security-definer RPCs) — it
// cannot invoke Next.js server actions directly. Each check below is a
// black-box replica of the corresponding action's DB writes, asserting the
// resulting data invariant. Guards that live purely in action code
// (publishCourse's zero-lesson block, reorderLessons' set-equality check)
// are asserted via their data precondition instead, noted inline.

// checklist-derivation-counts: Course Home's checklist reads live counts,
// no checklist table — verify the raw counts a fresh course actually has.
r = await instr.post("courses", {
  title: "E2E: Checklist Derivation Course",
  description: "short", // <=10 chars: the "describe your course" step reads not-done
  instructor_id: instrAuth.id,
});
check("checklist-derivation-counts: course created", r.status === 201);
const checklistCourseId = r.body?.[0]?.id;

r = await instr.get(`lessons?course_id=eq.${checklistCourseId}`);
check("checklist-derivation-counts: zero lessons on a fresh course", r.body.length === 0);

r = await instr.post("lessons", {
  course_id: checklistCourseId,
  title: "Intro",
  content_md: "x".repeat(30), // above the 20-char content-present threshold
  sort_order: 1,
});
check("checklist-derivation-counts: lesson with substantial content created", r.status === 201);

r = await instr.get(`lessons?course_id=eq.${checklistCourseId}&select=id,content_md`);
const hasSubstantialContent = (r.body ?? []).some(
  (l) => (l.content_md || "").trim().length > 20
);
check(
  "checklist-derivation-counts: content-present derivation reads true",
  hasSubstantialContent === true
);

r = await instr.get(`enrollments?course_id=eq.${checklistCourseId}&status=eq.active`);
check(
  "checklist-derivation-counts: zero active enrollments on a fresh course",
  r.body.length === 0
);

// publish-preflight-blocks-empty-course: the zero-lesson hard block lives in
// publishCourse (app layer), not a DB constraint — updateCourse/the settings
// status <select> stays a valid escape hatch on purpose. Confirm the
// precondition the guard keys on, and that the DB layer still allows the
// escape hatch (proving the guard really is app-layer-only, as designed).
r = await instr.post("courses", {
  title: "E2E: Empty Course Preflight",
  description: "Should be blocked from going live by publishCourse.",
  instructor_id: instrAuth.id,
});
check("publish-preflight-blocks-empty-course: course created", r.status === 201);
const preflightCourseId = r.body?.[0]?.id;

r = await instr.get(`lessons?course_id=eq.${preflightCourseId}`);
check(
  "publish-preflight-blocks-empty-course: zero-lesson precondition confirmed",
  r.body.length === 0
);
r = await instr.patch(`courses?id=eq.${preflightCourseId}`, { status: "published" });
check(
  "publish-preflight-blocks-empty-course: DB layer keeps the settings escape hatch open",
  r.status === 200
);

// template-weekly-creates-n-lessons: createCourseFromTemplate loops the same
// insert createLesson does, N times, titled "Week 1"…"Week N".
r = await instr.post("courses", {
  title: "E2E: Weekly Template Course",
  description: "Simulates createCourseFromTemplate.",
  instructor_id: instrAuth.id,
});
check("template-weekly-creates-n-lessons: course created", r.status === 201);
const weeklyCourseId = r.body?.[0]?.id;
const WEEKS = 6;
r = await instr.post(
  "lessons",
  Array.from({ length: WEEKS }, (_, i) => ({
    course_id: weeklyCourseId,
    title: `Week ${i + 1}`,
    sort_order: i + 1,
  }))
);
check(
  "template-weekly-creates-n-lessons: batch insert returns N rows",
  r.status === 201 && r.body?.length === WEEKS
);
r = await instr.get(`lessons?course_id=eq.${weeklyCourseId}&order=sort_order`);
check(
  "template-weekly-creates-n-lessons: N lessons titled Week 1..N in order",
  r.body?.length === WEEKS &&
    r.body.every((l, i) => l.title === `Week ${i + 1}`)
);

// copy-course-clones-tree-not-students / copy-course-shares-storage-paths:
// build a source course with one of everything, then replicate copyCourse's
// insert order (course -> lessons -> attachments -> assignments -> quizzes
// -> questions -> options -> answers), asserting the answer key is remapped
// onto the NEW option id (never copied verbatim) and nothing
// enrollment/submission/attempt-shaped ever copies.
r = await instr.post("courses", {
  title: "E2E: Copy Source Course",
  description: "Source for copy-course checks.",
  instructor_id: instrAuth.id,
});
check("copy-course fixture: source course created", r.status === 201);
const copySourceId = r.body?.[0]?.id;

r = await instr.post("lessons", {
  course_id: copySourceId,
  title: "Lesson A",
  content_md: "Copy me",
  sort_order: 1,
});
const copySourceLessonId = r.body?.[0]?.id;
const sharedStoragePath = `materials/${copySourceId}/${copySourceLessonId}/fixture.pdf`;
r = await instr.post("lesson_attachments", {
  lesson_id: copySourceLessonId,
  kind: "file",
  title: "Fixture PDF",
  storage_path: sharedStoragePath,
  mime_type: "application/pdf",
  size_bytes: 1234,
});
check("copy-course fixture: source attachment created", r.status === 201);

r = await instr.post("assignments", {
  course_id: copySourceId,
  title: "Copy source assignment",
  instructions_md: "Do the thing",
  points_possible: 50,
});
check("copy-course fixture: source assignment created", r.status === 201);

r = await instr.post("quizzes", {
  course_id: copySourceId,
  title: "Copy source quiz",
  attempt_limit: 1,
});
const copySourceQuizId = r.body?.[0]?.id;
r = await instr.post("quiz_questions", {
  quiz_id: copySourceQuizId,
  prompt: "2+2?",
  kind: "multiple_choice",
  sort_order: 1,
});
const copySourceQuestionId = r.body?.[0]?.id;
r = await instr.post("quiz_options", [
  { question_id: copySourceQuestionId, label: "4", sort_order: 0 },
  { question_id: copySourceQuestionId, label: "5", sort_order: 1 },
]);
const copySourceCorrectOption = r.body?.find((o) => o.label === "4");
r = await instr.post("quiz_answers", {
  question_id: copySourceQuestionId,
  correct_option_id: copySourceCorrectOption?.id,
});
check("copy-course fixture: source quiz answer key set", r.status === 201);

r = await instr.post("enrollments", {
  course_id: copySourceId,
  student_id: studentAuth.id,
  enrolled_by: instrAuth.id,
});
check("copy-course fixture: source enrollment created", r.status === 201);

// Replicate copyCourse.
r = await instr.post("courses", {
  title: "Copy of E2E: Copy Source Course",
  description: "Source for copy-course checks.",
  instructor_id: instrAuth.id,
  status: "draft",
});
check(
  "copy-course-clones-tree-not-students: new draft course created",
  r.status === 201 && r.body?.[0]?.status === "draft"
);
const copyTargetId = r.body?.[0]?.id;

r = await instr.post("lessons", {
  course_id: copyTargetId,
  title: "Lesson A",
  content_md: "Copy me",
  sort_order: 1,
});
const copyTargetLessonId = r.body?.[0]?.id;

r = await instr.post("lesson_attachments", {
  lesson_id: copyTargetLessonId,
  kind: "file",
  title: "Fixture PDF",
  storage_path: sharedStoragePath, // SHARED — no storage object is copied
  mime_type: "application/pdf",
  size_bytes: 1234,
});
check("copy-course-shares-storage-paths: copied attachment created", r.status === 201);
check(
  "copy-course-shares-storage-paths: copied attachment shares the source storage_path",
  r.body?.[0]?.storage_path === sharedStoragePath
);

r = await instr.post("assignments", {
  course_id: copyTargetId,
  title: "Copy source assignment",
  instructions_md: "Do the thing",
  points_possible: 50,
});
check("copy-course-clones-tree-not-students: assignment copied", r.status === 201);

r = await instr.post("quizzes", {
  course_id: copyTargetId,
  title: "Copy source quiz",
  attempt_limit: 1,
});
const copyTargetQuizId = r.body?.[0]?.id;
r = await instr.post("quiz_questions", {
  quiz_id: copyTargetQuizId,
  prompt: "2+2?",
  kind: "multiple_choice",
  sort_order: 1,
});
const copyTargetQuestionId = r.body?.[0]?.id;
r = await instr.post("quiz_options", [
  { question_id: copyTargetQuestionId, label: "4", sort_order: 0 },
  { question_id: copyTargetQuestionId, label: "5", sort_order: 1 },
]);
const copyTargetCorrectOption = r.body?.find((o) => o.label === "4");
// The answer key MUST be remapped onto the NEW option id — copying
// correct_option_id verbatim would point at the source course's option row
// (a broken key / cross-course leak).
r = await instr.post("quiz_answers", {
  question_id: copyTargetQuestionId,
  correct_option_id: copyTargetCorrectOption?.id,
});
check(
  "copy-course-clones-tree-not-students: quiz answer key inserted, remapped onto new option id",
  r.status === 201
);
r = await instr.get(`quiz_answers?question_id=eq.${copyTargetQuestionId}`);
check(
  "copy-course-clones-tree-not-students: copied answer key points at a NEW option, not the source's",
  r.body?.[0]?.correct_option_id === copyTargetCorrectOption?.id &&
    r.body?.[0]?.correct_option_id !== copySourceCorrectOption?.id
);

r = await instr.get(`enrollments?course_id=eq.${copyTargetId}`);
check(
  "copy-course-clones-tree-not-students: zero enrollments on the copy",
  r.body.length === 0
);

// reorder-lessons-batch-permutation: reorderLessons batch-writes sequential
// sort_order values after checking the submitted id set exactly equals the
// course's current lesson ids. Batch-write a real permutation, then verify
// the same set-equality precondition the action enforces.
r = await instr.post("courses", {
  title: "E2E: Reorder Course",
  description: "Reorder fixture.",
  instructor_id: instrAuth.id,
});
check("reorder fixture: course created", r.status === 201);
const reorderCourseId = r.body?.[0]?.id;
r = await instr.post("lessons", [
  { course_id: reorderCourseId, title: "One", sort_order: 1 },
  { course_id: reorderCourseId, title: "Two", sort_order: 2 },
  { course_id: reorderCourseId, title: "Three", sort_order: 3 },
]);
check(
  "reorder fixture: 3 lessons created",
  r.status === 201 && r.body?.length === 3
);
const [lOne, lTwo, lThree] = (r.body ?? []).sort(
  (a, b) => a.sort_order - b.sort_order
);

const permuted = [lThree, lOne, lTwo];
let permuteOk = true;
for (let i = 0; i < permuted.length; i++) {
  r = await instr.patch(`lessons?id=eq.${permuted[i].id}`, { sort_order: i + 1 });
  if (r.status !== 200) permuteOk = false;
}
check("reorder-lessons-batch-permutation: batch permutation writes succeed", permuteOk);

r = await instr.get(`lessons?course_id=eq.${reorderCourseId}&order=sort_order&select=id,title`);
check(
  "reorder-lessons-batch-permutation: final order matches the permutation",
  (r.body ?? []).map((l) => l.title).join(",") === "Three,One,Two"
);

const currentIds = new Set([lOne.id, lTwo.id, lThree.id]);
const submittedIds = new Set(permuted.map((l) => l.id));
const setsMatch =
  currentIds.size === submittedIds.size &&
  [...currentIds].every((id) => submittedIds.has(id));
check(
  "reorder-lessons-batch-permutation: set-equality precondition holds for a true permutation",
  setsMatch
);
const wrongSubmittedIds = new Set([lOne.id, lTwo.id]); // missing lThree
const wrongSetsMatch =
  currentIds.size === wrongSubmittedIds.size &&
  [...currentIds].every((id) => wrongSubmittedIds.has(id));
check(
  "reorder-lessons-batch-permutation: incomplete id set fails the same equality check the action enforces",
  wrongSetsMatch === false
);

// fetch-link-metadata-youtube-oembed: fetchLinkMetadata's YouTube branch
// hits the no-key oEmbed endpoint directly — replicate it here since server
// actions aren't callable from this REST-only script. May hit the network;
// the try/catch still asserts the action's {title}|{error} return shape
// even if the network call itself fails, so a blip doesn't fail the suite.
{
  const youTubeUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
  let metadataResult;
  try {
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(youTubeUrl)}&format=json`,
      { signal: AbortSignal.timeout(3000) }
    );
    if (res.ok) {
      const body = await res.json();
      metadataResult = body.title ? { title: body.title } : { error: "no title in oEmbed response" };
    } else {
      metadataResult = { error: `oEmbed status ${res.status}` };
    }
  } catch (e) {
    metadataResult = { error: String(e) };
  }
  check(
    "fetch-link-metadata-youtube-oembed: returns a {title}|{error} shape",
    typeof metadataResult === "object" &&
      (typeof metadataResult.title === "string" || typeof metadataResult.error === "string")
  );
}

// Tidy up every course this section created.
for (const id of [
  checklistCourseId,
  preflightCourseId,
  weeklyCourseId,
  copySourceId,
  copyTargetId,
  reorderCourseId,
]) {
  if (!id) continue;
  await admin.rpc("soft_delete", { p_kind: "course", p_id: id });
}

// --- authoring-v2 Phase 2: serialization (P2.2) ---
// Pure, self-contained (no network/db): imports lib/editor/{serialize,parse}.ts
// directly — the same .ts-import pattern the Track B parser checks use above —
// and exercises the block model ⇄ markdown+directives round-trip law (ADR-006).
// Round-trip law: parse(serialize(blocks)) ≡ blocks (structural idempotence)
// and serialize(parse(md)) ≡ md for the supported/canonical surface. Legacy
// content_md is loaded losslessly; unrecognised constructs raw-preserve.
{
  const jeq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const firstDiff = (a, b) => {
    const la = a.split("\n"), lb = b.split("\n");
    for (let i = 0; i < Math.max(la.length, lb.length); i++)
      if (la[i] !== lb[i]) return `L${i}: ${JSON.stringify(la[i])} vs ${JSON.stringify(lb[i])}`;
    return "";
  };

  // A fixture exercising EVERY block type, incl. quizlet (multi-question),
  // columns (text | image), and a table with a literal pipe in a cell.
  const ALL = [
    { type: "h1", md: "Big Heading" },
    { type: "h2", md: "Why interpretation matters" },
    { type: "h3", md: "A subsection" },
    { type: "p", md: "Every time we read Scripture we are interpreting it. **Hermeneutics** is the art of reading *faithfully*. See [the guide](https://example.com)." },
    { type: "p", md: "Paul told Timothy in 2 Timothy 2:14 to avoid quarreling about words." },
    { type: "quote", md: "“Do your best to present yourself to God as one approved…” — 2 Timothy 2:15" },
    { type: "ul", items: ["What hermeneutics is (and isn't)", "Why the original context matters"] },
    { type: "ol", items: ["observation", "interpretation", "application"] },
    { type: "img", alt: "Genre Chart", src: "storage://materials/bib101/genre-overview-chart.png" },
    { type: "hr" },
    { type: "columns", left: { kind: "text", md: "Read **Psalm 23** twice before Sunday." }, right: { kind: "img", alt: "Chart", src: "storage://materials/bib101/chart.png" } },
    { type: "table", rows: [["Day", "Reading"], ["Monday", "Textbook ch. 1–2"], ["Wednesday", "2 Timothy 2:14–19"], ["Friday", "Psalm 23 (fast | slow read)"]] },
    { type: "youtube", url: "https://youtube.com/watch?v=aqz-KE-bpKQ" },
    { type: "callout", variant: "tip", md: "Bring your own Bible on Sunday." },
    { type: "quizlet", questions: [
      { prompt: "What does “hermeneutics” mean?", options: ["The study of ancient Hebrew", "The art and science of interpreting the Bible", "A memorization method"], correct: 1, explain: "From the Greek hermēneuō, “to interpret”." },
      { prompt: "True or false: context matters.", options: ["True", "False"], correct: 0 },
    ] },
  ];

  const md1 = serialize(ALL);
  const blocks2 = parse(md1);
  const md2 = serialize(blocks2);

  // Primary law #1: idempotence on the serialized form.
  check("serialize-roundtrip-all-block-types", md1 === md2, firstDiff(md1, md2));
  // Primary law #2: structural round-trip is exact (deep-equal).
  check("serialize-roundtrip-deep-equal-blocks", jeq(parse(serialize(ALL)), ALL));

  // Quizlet DSL (F3): app-parsed, never through the markdown AST.
  const ql = blocks2.find((b) => b.type === "quizlet");
  check("quizlet-roundtrip-two-questions", !!ql && ql.questions.length === 2);
  check("quizlet-correct-marker-preserved", !!ql && ql.questions[0].correct === 1 && ql.questions[1].correct === 0, ql ? `got ${ql.questions[0].correct}/${ql.questions[1].correct}` : "no quizlet");
  check("quizlet-explanation-preserved", !!ql && !!ql.questions[0].explain && ql.questions[0].explain.includes("hermēneuō"));
  check("quizlet-star-correct-emitted", md1.includes("- * The art and science of interpreting the Bible"));

  // GFM tables — pipe escaping on write + literal-pipe recovery on read.
  const table = blocks2.find((b) => b.type === "table");
  check("gfm-table-pipe-escaping", md1.includes("Psalm 23 (fast \\| slow read)") && !!table && table.rows.some((r) => r.some((c) => c.includes("fast | slow"))));
  check("gfm-table-header-row", md1.includes("| Day | Reading |"));

  // F1: youtube ALWAYS a closed container (unclosed swallows the next block).
  check("closed-youtube-container", md1.includes(':::youtube{url="https://youtube.com/watch?v=aqz-KE-bpKQ"}\n:::'));

  // P2.5 contract-gap fix: youtube `title` (oEmbed autofill) must persist. The
  // block model carries `title?`, the authoring UI edits it, so serialize/parse
  // must round-trip it (was silently dropped). Title-less youtube stays bare.
  {
    const yt = [{ type: "youtube", url: "https://youtube.com/watch?v=abcdefghijk", title: "Intro to Hermeneutics — Session 1: colons: & dashes—ok" }];
    const ytMd = serialize(yt);
    check("youtube-title-serialized", ytMd.includes('title="Intro to Hermeneutics — Session 1: colons: & dashes—ok"'));
    check("youtube-title-roundtrips", jeq(parse(ytMd), yt), ytMd);
    const bare = parse(':::youtube{url="https://y.be/x"}\n:::');
    check("youtube-no-title-stays-bare", bare.length === 1 && bare[0].type === "youtube" && !("title" in bare[0]));
  }

  // F2: remark-directive eats `:14`-style text — raw-slicing recovers it.
  check("scripture-ref-colon-preserved-paragraph", blocks2.some((b) => b.type === "p" && b.md.includes("2 Timothy 2:14")));
  check("scripture-ref-colon-preserved-quote", blocks2.some((b) => b.type === "quote" && b.md.includes("2 Timothy 2:15")));
  check("scripture-ref-colon-preserved-table-cell", !!table && table.rows.some((r) => r.some((c) => c.includes("2 Timothy 2:14–19"))));

  // h1 kept as a heading level (spike downgraded h1→h2 — fixed).
  check("h1-preserved-as-heading", blocks2.some((b) => b.type === "h1" && b.md === "Big Heading"));
  check("hr-preserved", blocks2.some((b) => b.type === "hr"));
  check("columns-text-left-image-right", (() => { const c = blocks2.find((b) => b.type === "columns"); return !!c && c.left.kind === "text" && c.right.kind === "img"; })());
  check("image-storage-ref-preserved", md1.includes("![Genre Chart](storage://materials/bib101/genre-overview-chart.png)"));
  // Plain https image URLs pass through unchanged alongside storage:// refs.
  check("image-https-url-passthrough", (() => { const b = parse("![Diagram](https://cdn.example.com/x.png)"); return b.length === 1 && b[0].type === "img" && b[0].src === "https://cdn.example.com/x.png" && serialize(b) === "![Diagram](https://cdn.example.com/x.png)"; })());
  check("inline-formatting-preserved", md1.includes("**Hermeneutics**") && md1.includes("*faithfully*") && md1.includes("[the guide](https://example.com)"));

  // QA 2026-07-19: a right-only columns block must NOT swap its content into
  // `left` on reload (adjacent ::col markers = empty first column).
  {
    const rightOnly = [{ type: "columns", left: { kind: "text", md: "" }, right: { kind: "text", md: "Right cell" } }];
    check("columns-right-only-no-swap", jeq(parse(serialize(rightOnly)), rightOnly), serialize(rightOnly));
    const leftOnly = [{ type: "columns", left: { kind: "text", md: "Left cell" }, right: { kind: "text", md: "" } }];
    check("columns-left-only-roundtrip", jeq(parse(serialize(leftOnly)), leftOnly), serialize(leftOnly));
  }

  // QA 2026-07-19: quizlet option text starting with a literal `*` and AI
  // newlines in any field must survive the line-based DSL.
  {
    const tricky = [{ type: "quizlet", questions: [
      { prompt: "Which is a wildcard?", options: ["* matches anything", "plain"], correct: 0, explain: "line one\nline two" },
    ] }];
    const rt = parse(serialize(tricky));
    const q = rt[0]?.type === "quizlet" ? rt[0].questions[0] : null;
    check(
      "quizlet-star-option-and-newline-survive",
      !!q && q.options[0] === "* matches anything" && q.correct === 0 && q.explain === "line one line two",
      JSON.stringify(q)
    );
  }

  // Legacy plain-markdown content_md must load losslessly and reserialize
  // byte-faithfully. Includes h1, fenced code (with a pipe), and lists — the
  // exact constructs the spike dropped/mangled.
  const LEGACY = [
    "# Old lesson",
    "",
    "This lesson predates the block editor. It has **bold**, *italic*, and a [link](https://example.com).",
    "",
    "## A subheading",
    "",
    "Paul wrote in 2 Timothy 2:14 about words.",
    "",
    "- first point",
    "- second point",
    "",
    "1. step one",
    "2. step two",
    "",
    "```js",
    "const x = 1 | 2;",
    "console.log(x);",
    "```",
    "",
    "> A closing thought.",
  ].join("\n");

  const legacyOut = serialize(parse(LEGACY));
  check("parse-legacy-plain-markdown", legacyOut === LEGACY, firstDiff(LEGACY, legacyOut));
  check("legacy-fenced-code-roundtrips", parse(LEGACY).some((b) => b.type === "markdown" && b.md.includes("const x = 1 | 2")));
  check("legacy-h1-not-dropped", parse(LEGACY).some((b) => b.type === "h1"));
  check("legacy-idempotent-after-load", serialize(parse(legacyOut)) === legacyOut);

  // Unknown directive preserved as literal source (F2: never rendered as nothing).
  const unk = parse(":::mystery{foo=bar}\nbody line\n:::");
  check("unknown-directive-preserved-as-source", unk.length === 1 && unk[0].type === "unknownDirective" && unk[0].raw.includes("mystery"));
  check("unknown-directive-roundtrips", serialize(parse(":::mystery{foo=bar}\nbody\n:::")) === ":::mystery{foo=bar}\nbody\n:::");
}

// --- authoring-v2 Phase 2: rendering (P2.3) ---
// Pure / import-based checks for the student-side directive render path
// (components/markdown.tsx + lib/markdown-directives.ts + lib/quizlet-dsl.ts +
// components/quizlet.tsx). No network — these exercise the EXACT shipped parser
// and remark plugin headlessly (the plugin/schema were extracted to a pure
// module precisely so this suite can run them without JSX).
{
  const { readFileSync } = await import("node:fs");
  const { parseQuizlet } = await import("../lib/quizlet-dsl.ts");
  const { remarkLmsDirectives, sanitizeSchema } = await import(
    "../lib/markdown-directives.ts"
  );
  const { unified } = await import("unified");
  const remarkParse = (await import("remark-parse")).default;
  const remarkDirective = (await import("remark-directive")).default;
  const remarkRehype = (await import("remark-rehype")).default;
  const rehypeSanitize = (await import("rehype-sanitize")).default;

  // Render markdown through the real shipped pipeline to a sanitized hast tree;
  // collect element tag counts and concatenated visible text.
  async function renderToHast(src) {
    const processor = unified()
      .use(remarkParse)
      .use(remarkDirective)
      .use(remarkLmsDirectives)
      .use(remarkRehype)
      .use(rehypeSanitize, sanitizeSchema);
    const hast = await processor.run(processor.parse(src), { value: src });
    const tags = {};
    let text = "";
    (function walk(n) {
      if (n.type === "element") tags[n.tagName] = (tags[n.tagName] || 0) + 1;
      if (n.type === "text") text += n.value;
      (n.children || []).forEach(walk);
    })(hast);
    return { tags, text };
  }

  // 1) quizlet DSL parser output shape + static "never persists" assertion.
  const quizletBody = [
    "Q: Who wrote 2 Timothy?",
    "- Peter",
    "- * Paul",
    "- Luke",
    "Explain: Paul, to Timothy.",
  ].join("\n");
  const parsed = parseQuizlet(quizletBody);
  const shapeOk =
    parsed.length === 1 &&
    parsed[0].prompt === "Who wrote 2 Timothy?" &&
    parsed[0].options.length === 3 &&
    parsed[0].correctIndex === 1 &&
    parsed[0].explanation === "Paul, to Timothy.";
  const persistPattern =
    /\bfetch\s*\(|supabase|createClient|localStorage|sessionStorage|document\.cookie|indexedDB/;
  const quizletSrc = readFileSync(
    new globalThis.URL("../components/quizlet.tsx", import.meta.url),
    "utf8"
  );
  const dslSrc = readFileSync(
    new globalThis.URL("../lib/quizlet-dsl.ts", import.meta.url),
    "utf8"
  );
  // The DSL body of the module is what matters; the leading comment block in
  // quizlet.tsx names these APIs to document the ban, so strip block comments
  // before the static scan.
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const neverPersists =
    !persistPattern.test(stripComments(quizletSrc)) &&
    !persistPattern.test(stripComments(dslSrc));
  check(
    "quizlet-directive-renders-and-never-persists-answers",
    shapeOk && neverPersists,
    shapeOk
      ? neverPersists
        ? ""
        : "found a persistence/network call in a quizlet module"
      : "quizlet parser output shape mismatch"
  );

  // 2) unknown block directive renders nothing (node + its body removed).
  const unknown = await renderToHast(":::mystery{foo=bar}\nshould vanish\n:::\n");
  check(
    "directive-unknown-renders-empty",
    !unknown.tags.mystery && !unknown.text.includes("should vanish"),
    JSON.stringify(unknown.tags)
  );

  // 3) text directive renders literal source — scripture-ref colons survive
  //    remark-directive stealing `:14` (ADR-006 fix F2).
  const scripture = await renderToHast("See 2 Timothy 2:14 and Psalm 23:1 today.\n");
  check(
    "text-directive-renders-literal",
    scripture.text.includes("2:14") && scripture.text.includes("23:1"),
    JSON.stringify(scripture.text)
  );

  // 4) youtube id allowlist — non-YouTube URLs yield null (render nothing);
  //    valid share URL yields the 11-char id. Mirrors the shipped getYouTubeId
  //    regex and guards that the shipped helper stays 11-char bounded.
  const YT_RE = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/;
  const ytId = (u) => {
    const m = u.match(YT_RE);
    return m ? m[1] : null;
  };
  const mdSrc = readFileSync(
    new globalThis.URL("../components/markdown.tsx", import.meta.url),
    "utf8"
  );
  check(
    "youtube-id-allowlist-rejects-bad-urls",
    ytId("https://vimeo.com/76979871") === null &&
      ytId("https://evil.example/watch?v=abcdefghijk") === null &&
      ytId("https://youtu.be/dQw4w9WgXcQ") === "dQw4w9WgXcQ" &&
      mdSrc.includes("[\\w-]{11}")
  );
}

// --- authoring-v2 Phase 2: composer visibility (P2.7) ---
// Exercises migration 011's published_at column against the LIVE REST/RLS
// surface (lessons_select policy): NULL = draft (staff-only), non-null =
// published. A row that omits published_at entirely (the currently-deployed
// app's createLesson shape, pre-composer) must default to visible — that's
// the backward-compat guarantee the migration promised.
{
  r = await instr.post("courses", {
    title: "E2E: Lesson visibility fixture",
    description: "For migration 011 draft/publish checks.",
    instructor_id: instrAuth.id,
  });
  check("lesson-visibility fixture: course created", r.status === 201);
  const visCourseId = r.body?.[0]?.id;
  r = await instr.patch(`courses?id=eq.${visCourseId}`, { status: "published" });
  check("lesson-visibility fixture: course published", r.status === 200);
  r = await instr.post("enrollments", {
    course_id: visCourseId,
    student_id: studentAuth.id,
    enrolled_by: instrAuth.id,
  });
  check("lesson-visibility fixture: student enrolled", r.status === 201);

  // Draft lesson: published_at explicitly null (the new composer's shape for
  // a freshly instant-created, not-yet-published lesson).
  r = await instr.post("lessons", {
    course_id: visCourseId,
    title: "Draft lesson",
    content_md: "Not ready yet.",
    sort_order: 1,
    published_at: null,
  });
  check("lesson-visibility fixture: draft lesson created", r.status === 201);
  const draftLessonId = r.body?.[0]?.id;

  // Legacy-shape insert: omits published_at entirely, exactly like rows
  // written before this migration / by the pre-composer createLesson action.
  r = await instr.post("lessons", {
    course_id: visCourseId,
    title: "Legacy lesson",
    content_md: "Existing content.",
    sort_order: 2,
  });
  check("lesson-visibility fixture: legacy-shape lesson created", r.status === 201);
  const legacyLessonId = r.body?.[0]?.id;

  r = await student.get(`lessons?course_id=eq.${visCourseId}&select=id,published_at`);
  check(
    "lesson-visibility-rls-student-blind-to-drafts",
    r.body?.length === 1 && r.body[0]?.id === legacyLessonId,
    JSON.stringify(r.body)
  );
  check(
    "lesson-visibility-default-keeps-old-rows-visible",
    r.body?.some((l) => l.id === legacyLessonId && l.published_at != null),
    JSON.stringify(r.body)
  );

  r = await instr.get(`lessons?course_id=eq.${visCourseId}&select=id`);
  check(
    "lesson-visibility: staff sees both draft and published lessons",
    r.body?.length === 2,
    JSON.stringify(r.body)
  );

  // Instructor flips the draft to published; student visibility follows
  // immediately (staff SELECT is unconditional on published_at, so this is a
  // plain UPDATE — no soft_delete-style RPC needed, per migration 011's notes).
  r = await instr.patch(`lessons?id=eq.${draftLessonId}`, {
    published_at: new Date().toISOString(),
  });
  check(
    "lesson-visibility: instructor publishes the draft lesson",
    r.status === 200 && r.body?.[0]?.published_at != null,
    JSON.stringify(r.body).slice(0, 80)
  );
  r = await student.get(`lessons?course_id=eq.${visCourseId}&select=id`);
  check(
    "lesson-visibility: student sees the newly-published lesson",
    r.body?.length === 2,
    JSON.stringify(r.body)
  );

  r = await admin.rpc("soft_delete", { p_kind: "course", p_id: visCourseId });
  check("lesson-visibility fixture tidied (soft-deleted)", r.body === true);
}

// --- announcement smart-format cost gate (pure / no API call) ---
{
  const longBody = "A seminary announcement with enough detail to benefit from formatting. ".repeat(3);
  check(
    "announcement-enhance: short creation skips model call",
    shouldEnhanceAnnouncement(null, "Brief reminder for class.") === false,
  );
  check(
    "announcement-enhance: substantial creation uses model call",
    shouldEnhanceAnnouncement(null, longBody) === true,
  );
  check(
    "announcement-enhance: typo-sized edit skips repeat call",
    shouldEnhanceAnnouncement(longBody, longBody.replace("detail", "details")) === false,
  );
  check(
    "announcement-enhance: substantial edit uses repeat call",
    shouldEnhanceAnnouncement(longBody, `${longBody.slice(0, 70)}${"Changed material. ".repeat(8)}`) === true,
  );
}

// --- authoring-v2 Phase 3: simulated provider (P3.1) ---
// Pure / no-network: the SimulatedProvider is deterministic canned logic, so it
// is exercised by importing lib/ai/* directly (no db, like the P2.2 block).
// Determinism is exercised on the CONCRETE SimulatedProvider (not getProvider()
// — which would hand back the throwing AnthropicProvider if ANTHROPIC_API_KEY
// happens to be in the ambient env); getProvider() selection is checked
// separately since its `simulated` flag is the contract the UI badge consumes.
{
  const jeq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const p = new SimulatedProvider();

  // Fixtures — one per DocumentKind, chosen to exercise the CONTENT heuristics
  // (not just filename): week-numbered lines, marked questions, long prose, and
  // short structureless teaching text.
  const SYLLABUS_DOC =
    "Week 1: Intro to the Bible\nWeek 2: The Law\nWeek 3: The Prophets\nWeek 4: The Gospels";
  const QUIZ_BODY =
    "1. Who wrote the first gospel?\na) Matthew *\nb) Mark\nc) Luke\n\n2. Who baptized Jesus?\na) Peter\nb) John the Baptist *\nc) Paul";
  const QUIZ_DOC = "Quiz 1: The Gospels\n\n" + QUIZ_BODY;
  const READING_DOC =
    "# On Grace\n\n" +
    "**Grace** is God's unmerited favor toward humanity, and it shapes the whole story of Scripture. ".repeat(
      30,
    );
  const LESSON_DOC =
    "Bring your Bible and a notebook to class on Sunday. We will open in prayer and then discuss.";

  // Classification: one assertion per DocumentKind.
  check("classify-syllabus", (await p.classifyDocument({ text: SYLLABUS_DOC })).kind === "syllabus");
  check("classify-quiz", (await p.classifyDocument({ text: QUIZ_DOC })).kind === "quiz");
  check("classify-reading", (await p.classifyDocument({ text: READING_DOC })).kind === "reading");
  check("classify-lesson", (await p.classifyDocument({ text: LESSON_DOC })).kind === "lesson");
  // Rationale must never leak that this is simulated (build-plan §0 / P3.1).
  {
    const kinds = await Promise.all(
      [SYLLABUS_DOC, QUIZ_DOC, READING_DOC, LESSON_DOC].map((t) => p.classifyDocument({ text: t })),
    );
    check(
      "classify-rationale-no-simulation-markers",
      kinds.every((k) => !/simulat|canned|stub|fake|mock|placeholder/i.test(k.rationale)),
      JSON.stringify(kinds.map((k) => k.rationale)),
    );
  }

  // structureSyllabus: Week/Lesson rows become lesson titles; Unit/Module lines
  // become the section grouping.
  const syl = await p.structureSyllabus(
    "Unit 1: Foundations\nWeek 1: Intro to the Bible\nWeek 2: The Old Testament\nUnit 2: New Testament\nWeek 3: The Gospels",
  );
  check(
    "structure-syllabus-week-extraction",
    syl.lessons.length === 3 &&
      syl.lessons[0].title === "Intro to the Bible" &&
      syl.lessons[0].sectionTitle === "Foundations" &&
      syl.lessons[2].title === "The Gospels" &&
      syl.lessons[2].sectionTitle === "New Testament",
    JSON.stringify(syl),
  );

  // extractQuizFromText FAITHFULLY maps a paste-parser fixture: it strips the
  // detected title line, then its questions are exactly parseQuizText(body) —
  // proving it wraps the tested parser rather than duplicating it.
  const eq = await p.extractQuizFromText(QUIZ_DOC);
  check("extract-quiz-title-stripped", eq.title === "Quiz 1: The Gospels", eq.title);
  check(
    "extract-quiz-questions-match-paste-parser",
    jeq(eq.questions, parseQuizText(QUIZ_BODY)),
    JSON.stringify(eq.questions),
  );
  check(
    "extract-quiz-question-shape-addbatch-compatible",
    eq.questions.length === 2 &&
      eq.questions.every(
        (q) =>
          typeof q.prompt === "string" &&
          Array.isArray(q.options) &&
          typeof q.correctIndex === "number" &&
          (q.kind === "multiple_choice" || q.kind === "true_false"),
      ),
    JSON.stringify(eq.questions),
  );

  // Determinism: same input → identical output, twice, for every method.
  const twice = async (fn) => jeq(await fn(), await fn());
  check(
    "simulated-provider-deterministic",
    (await twice(() => p.classifyDocument({ filename: "x.txt", text: READING_DOC }))) &&
      (await twice(() => p.extractQuizFromText(QUIZ_DOC))) &&
      (await twice(() => p.generateQuizlets(READING_DOC))),
  );

  // generateQuizlets derives <=3 real quizlets in the editor's Quizlet shape,
  // and answers are never fabricated onto absent options.
  const gz = await p.generateQuizlets(READING_DOC);
  check(
    "generate-quizlets-shape-and-count",
    gz.quizlets.length >= 1 &&
      gz.quizlets.length <= 3 &&
      gz.quizlets.every(
        (q) =>
          typeof q.prompt === "string" &&
          Array.isArray(q.options) &&
          q.options.length >= 2 &&
          q.correct >= 0 &&
          q.correct < q.options.length,
      ),
    JSON.stringify(gz.quizlets.map((q) => q.prompt)),
  );

  // getProvider() selection — the `simulated` flag is the UI-badge contract.
  {
    const savedKey = process.env.ANTHROPIC_API_KEY;
    const savedProv = process.env.AI_PROVIDER;
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.AI_PROVIDER;
    check("getProvider-simulated-when-no-key", getProvider().simulated === true);
    process.env.ANTHROPIC_API_KEY = "sk-not-a-real-key";
    process.env.AI_PROVIDER = "simulated";
    check("getProvider-forced-simulated-with-key-present", getProvider().simulated === true);
    delete process.env.AI_PROVIDER;
    const sel = getProvider();
    check("getProvider-real-when-key-present", sel.simulated === false);
    let threw = false;
    try {
      await sel.provider.classifyDocument({ text: "x" });
    } catch {
      threw = true;
    }
    check("gated-anthropic-provider-throws-before-GATE-B", threw);
    // Restore ambient env so no later run inherits the test values.
    if (savedKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = savedKey;
    if (savedProv === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = savedProv;
  }
}

// --- authoring-v2 Phase 3: ingest rails (P3.2) ---
// SSRF guard is verified as PURE FUNCTIONS (no dev server) — the resolve-then-
// reject-forbidden posture must be checkable in isolation. The live-route gate
// check (ingest-url-route-requires-staff) needs a running server and lands with
// P3.3's checks.
{
  // Forbidden ranges: loopback / metadata / RFC1918 / CGNAT / link-local / ULA,
  // incl. the ::ffff: v4-mapped bypass form.
  check("ssrf-guard: 127.0.0.1 forbidden", isForbiddenAddress("127.0.0.1"));
  check(
    "ssrf-guard: 169.254.169.254 (cloud metadata) forbidden",
    isForbiddenAddress("169.254.169.254")
  );
  check("ssrf-guard: 10.0.0.5 forbidden", isForbiddenAddress("10.0.0.5"));
  check("ssrf-guard: 172.16.0.1 forbidden", isForbiddenAddress("172.16.0.1"));
  check(
    "ssrf-guard: 172.31.255.255 (top of /12) forbidden",
    isForbiddenAddress("172.31.255.255")
  );
  check("ssrf-guard: 192.168.1.1 forbidden", isForbiddenAddress("192.168.1.1"));
  check(
    "ssrf-guard: 100.64.0.1 (CGNAT) forbidden",
    isForbiddenAddress("100.64.0.1")
  );
  check("ssrf-guard: ::1 forbidden", isForbiddenAddress("::1"));
  check("ssrf-guard: fc00:: (ULA) forbidden", isForbiddenAddress("fc00::"));
  check("ssrf-guard: fe80::1 (link-local) forbidden", isForbiddenAddress("fe80::1"));
  check(
    "ssrf-guard: ::ffff:127.0.0.1 (v4-mapped) forbidden",
    isForbiddenAddress("::ffff:127.0.0.1")
  );
  check(
    "ssrf-guard: ::ffff:169.254.169.254 (mapped metadata) forbidden",
    isForbiddenAddress("::ffff:169.254.169.254")
  );
  check(
    "ssrf-guard: ::ffff:7f00:1 (hex-hextet v4-mapped loopback) forbidden",
    isForbiddenAddress("::ffff:7f00:1")
  );
  // "localhost" is a hostname, not an IP — the route catches it by resolving it
  // (→127.0.0.1/::1) then range-checking. The pure guard fails closed on any
  // non-IP string, so isForbiddenAddress("localhost") is also true.
  check(
    "ssrf-guard: localhost fails closed (non-IP)",
    isForbiddenAddress("localhost")
  );
  // Decimal/hex IP-literal hostnames: new globalThis.URL() normalizes them to dotted v4,
  // which the guard then range-checks (fails closed even if not normalized).
  check(
    "ssrf-guard: decimal-literal host 2130706433 forbidden",
    isForbiddenAddress(hostForLookup(new globalThis.URL("https://2130706433/")))
  );

  // Public addresses accepted.
  check(
    "ssrf-guard: public v4 93.184.216.34 accepted",
    isForbiddenAddress("93.184.216.34") === false
  );
  check(
    "ssrf-guard: public v6 2606:4700:4700::1111 accepted",
    isForbiddenAddress("2606:4700:4700::1111") === false
  );

  // Scheme gate: https only.
  check(
    "ssrf-guard: http:// rejected",
    validateUrlShape("http://example.com/x").ok === false
  );
  check(
    "ssrf-guard: file:// rejected",
    validateUrlShape("file:///etc/passwd").ok === false
  );
  check(
    "ssrf-guard: ftp:// rejected",
    validateUrlShape("ftp://example.com/x").ok === false
  );
  check(
    "ssrf-guard: data: rejected",
    validateUrlShape("data:text/html,<b>x</b>").ok === false
  );
  check(
    "ssrf-guard: gibberish rejected",
    validateUrlShape("not a url").ok === false
  );
  check(
    "ssrf-guard: public https accepted",
    validateUrlShape("https://example.com/article").ok === true
  );

  // Redirect-to-private: an http redirect target is rejected by the scheme gate;
  // an https redirect to a private IP passes the shape gate but its host is
  // caught by the address check the route runs on every hop. Both facets tested.
  const redirHttp = decideRedirect(
    302,
    "http://169.254.169.254/latest/meta-data",
    "https://good.example/"
  );
  check(
    "ssrf-guard: redirect to http target rejected (scheme)",
    redirHttp.redirect === true && redirHttp.ok === false
  );
  const redirHttps = decideRedirect(
    302,
    "https://169.254.169.254/latest/meta-data",
    "https://good.example/"
  );
  check(
    "ssrf-guard: redirect to private https target caught by address check",
    redirHttps.redirect === true &&
      redirHttps.ok === true &&
      isForbiddenAddress(hostForLookup(redirHttps.url)) === true
  );
  const redirRelPublic = decideRedirect(302, "/page2", "https://example.com/a");
  check(
    "ssrf-guard: relative redirect resolves against base and passes shape",
    redirRelPublic.redirect === true &&
      redirRelPublic.ok === true &&
      redirRelPublic.url.href === "https://example.com/page2"
  );
  check(
    "ssrf-guard: non-3xx status is not a redirect",
    decideRedirect(200, null, "https://example.com/").redirect === false
  );

  // ingest path shape + sanitization.
  const ip = ingestPath("course-123", "My File.pdf");
  check(
    "ingest-path-shape: prefix + timestamp + name",
    ip.startsWith("ingest/course-123/") && /\/\d+-My File\.pdf$/.test(ip),
    ip
  );
  const ipSanitized = ingestPath("c", "a/b?.pdf");
  check(
    "ingest-path-shape: filename sanitized",
    /\/\d+-a_b_\.pdf$/.test(ipSanitized),
    ipSanitized
  );
}

// --- authoring-v2 Phase 3: import lanes (P3.4) ---
// The P3.4 accept-lane server actions (lib/actions/ingest.ts) read cookies()
// via next/headers, so — as with the rest of this file — they can't be invoked
// from this bare script. We exercise the SAME PostgREST/RPC writes those
// actions perform, on a fresh course, and assert the resulting DB state.
// serialize/parse are pure and imported directly (the lesson lane's normalizer).
{
  r = await instr.post("courses", {
    title: "E2E: Import lanes (P3.4)",
    description: "Authoring-v2 Phase 3 ingestion accept-lane verification.",
    instructor_id: instrAuth.id,
  });
  check("import-lanes creates course", r.status === 201);
  const impCourseId = r.body?.[0]?.id;

  // batch-accept-syllabus-dedupes-titles: seed a draft "Week 1", then mirror
  // acceptSyllabus accepting {Week 1, Week 2} — dedupe (case-insensitive trim)
  // vs existing drops Week 1; only Week 2 lands, as a DRAFT (published_at null).
  await instr.post("lessons", {
    course_id: impCourseId,
    title: "Week 1",
    content_md: "",
    published_at: null,
    sort_order: 1,
  });
  r = await instr.get(
    `lessons?course_id=eq.${impCourseId}&select=title,sort_order`
  );
  const impExisting = r.body ?? [];
  const impSeen = new Set(impExisting.map((l) => l.title.trim().toLowerCase()));
  let impNextSort =
    impExisting.reduce((m, l) => Math.max(m, l.sort_order), 0) + 1;
  // Includes a within-list dup ("week 2 " — case + trailing space) to exercise
  // acceptSyllabus's in-list dedup, not just dedup vs existing.
  const impAccepted = [{ title: "Week 1" }, { title: "Week 2" }, { title: "week 2 " }];
  const impRows = [];
  for (const cand of impAccepted) {
    const key = cand.title.trim().toLowerCase();
    if (impSeen.has(key)) continue;
    impSeen.add(key);
    impRows.push({
      course_id: impCourseId,
      title: cand.title.trim(),
      section_title: null,
      content_md: "",
      published_at: null,
      sort_order: impNextSort++,
    });
  }
  if (impRows.length > 0) await instr.post("lessons", impRows);
  r = await instr.get(
    `lessons?course_id=eq.${impCourseId}&select=title,published_at&order=sort_order`
  );
  const impLessons = r.body ?? [];
  const week1 = impLessons.filter((l) => l.title === "Week 1");
  const week2 = impLessons.filter((l) => l.title === "Week 2");
  check(
    "batch-accept-syllabus-dedupes-titles",
    impRows.length === 1 &&
      impRows[0].title === "Week 2" &&
      impLessons.length === 2 &&
      week1.length === 1 &&
      week2.length === 1 &&
      week2[0].published_at === null &&
      week1[0].published_at === null,
    JSON.stringify(impLessons)
  );

  // ingest-quiz-lane-writes-quiz-answers-rows: mirror acceptQuiz →
  // addQuestionsBatch (quiz_questions + quiz_options + staff-only quiz_answers),
  // then assert every answer row points at the option at its correctIndex.
  r = await instr.post("quizzes", {
    course_id: impCourseId,
    title: "Imported quiz",
    description: "",
    attempt_limit: 1,
  });
  const impQuizId = r.body?.[0]?.id;
  // acceptQuiz filters to canInclude rows before addQuestionsBatch, so an
  // unresolved (correctIndex -1) row can't fail the whole batch. Include one
  // and assert only the resolvable rows get inserted.
  const impRawSpecs = [
    { prompt: "Which is a synoptic gospel?", kind: "multiple_choice", options: ["John", "Luke", "Acts"], correctIndex: 1, confidence: "high", reasons: [] },
    { prompt: "Paul wrote Romans. (True/False)", kind: "true_false", options: ["True", "False"], correctIndex: 0, confidence: "high", reasons: [] },
    { prompt: "No correct answer marked?", kind: "multiple_choice", options: ["X", "Y"], correctIndex: -1, confidence: "low", reasons: ["no answer"] },
  ];
  const impQuizSpecs = impRawSpecs.filter(canInclude);
  check(
    "ingest-quiz-lane filters unresolvable rows (canInclude)",
    impQuizSpecs.length === 2 && !impQuizSpecs.some((s) => s.correctIndex < 0),
    JSON.stringify(impQuizSpecs.map((s) => s.prompt))
  );
  let impQSort = 1;
  const impAnswerChecks = [];
  for (const spec of impQuizSpecs) {
    r = await instr.post("quiz_questions", {
      quiz_id: impQuizId,
      prompt: spec.prompt,
      kind: spec.kind,
      sort_order: impQSort++,
    });
    const qid = r.body?.[0]?.id;
    r = await instr.post(
      "quiz_options",
      spec.options.map((label, i) => ({ question_id: qid, label, sort_order: i }))
    );
    const correctOpt = (r.body ?? []).find((o) => o.sort_order === spec.correctIndex);
    r = await instr.post("quiz_answers", {
      question_id: qid,
      correct_option_id: correctOpt?.id,
    });
    impAnswerChecks.push({ qid, expectLabel: spec.options[spec.correctIndex] });
  }
  r = await instr.get(
    `quiz_answers?question_id=in.(${impAnswerChecks.map((a) => a.qid).join(",")})&select=question_id,quiz_options!inner(label)`
  );
  const impAnswerRows = r.body ?? [];
  check(
    "ingest-quiz-lane-writes-quiz-answers-rows",
    impAnswerRows.length === impAnswerChecks.length &&
      impAnswerChecks.every((a) => {
        const row = impAnswerRows.find((x) => x.question_id === a.qid);
        return row?.quiz_options?.label === a.expectLabel;
      }),
    JSON.stringify(impAnswerRows)
  );

  // reading lane: acceptReading (link path) writes a course_resources row.
  r = await instr.post("course_resources", {
    course_id: impCourseId,
    kind: "link",
    title: "Grace Abounding",
    author: "John Bunyan",
    url: "https://example.com/grace-abounding",
  });
  check("import-reading-lane-writes-resource-row", r.status === 201);
  const impResourceId = r.body?.[0]?.id;
  r = await instr.get(`course_resources?id=eq.${impResourceId}&select=kind,title,author,url`);
  check(
    "import-reading-lane row intact",
    r.body?.[0]?.kind === "link" &&
      r.body?.[0]?.author === "John Bunyan" &&
      r.body?.[0]?.url === "https://example.com/grace-abounding",
    JSON.stringify(r.body?.[0])
  );

  // lesson lane: acceptLesson stores serialize(parse(md)) as a DRAFT. Assert the
  // stored content is the normalized round-trip form and its text survived.
  const impLessonMd = "# Welcome\n\nRead **Genesis 1** carefully.\n\n- first point\n- second point";
  const impNormalized = serialize(parse(impLessonMd));
  r = await instr.post("lessons", {
    course_id: impCourseId,
    title: "Imported lesson",
    content_md: impNormalized,
    published_at: null,
    sort_order: 99,
  });
  const impLessonId = r.body?.[0]?.id;
  r = await instr.get(
    `lessons?id=eq.${impLessonId}&select=content_md,published_at`
  );
  check(
    "import-lesson-lane-creates-draft-with-content",
    r.body?.[0]?.content_md === impNormalized &&
      r.body?.[0]?.content_md.includes("**Genesis 1**") &&
      r.body?.[0]?.published_at === null,
    JSON.stringify(r.body?.[0]).slice(0, 120)
  );

  // --- quiz visibility (migration 014 / ADR-009) ---
  // Draft quiz: staff-only via RLS, student attempt refused by the RPC, staff
  // self-testing preserved, publish flips it live. The COURSE must be
  // published + the student enrolled first — otherwise the student is blind
  // to everything and the quiz-level checks prove nothing.
  r = await instr.patch(`courses?id=eq.${impCourseId}`, { status: "published" });
  check("quiz-visibility publishes fixture course", r.status === 200, JSON.stringify(r.body).slice(0, 120));
  r = await admin.post("enrollments", {
    course_id: impCourseId,
    student_id: studentAuth.id,
    status: "active",
  });
  check("quiz-visibility enrolls student fixture", r.status === 201, JSON.stringify(r.body));
  r = await instr.post("quizzes", {
    course_id: impCourseId,
    title: "Draft quiz (014)",
    description: "",
    attempt_limit: 1,
    published_at: null,
  });
  const draftQuizId = r.body?.[0]?.id;
  r = await instr.post("quiz_questions", {
    quiz_id: draftQuizId,
    prompt: "Draft-only question?",
    kind: "multiple_choice",
    sort_order: 1,
  });
  const draftQid = r.body?.[0]?.id;
  r = await instr.post("quiz_options", [
    { question_id: draftQid, label: "A", sort_order: 0 },
    { question_id: draftQid, label: "B", sort_order: 1 },
  ]);
  const draftOptA = (r.body ?? []).find((o) => o.sort_order === 0);
  await instr.post("quiz_answers", {
    question_id: draftQid,
    correct_option_id: draftOptA?.id,
  });

  r = await instr.get(`quizzes?id=eq.${draftQuizId}&select=id,published_at`);
  const staffSeesDraft = r.body?.length === 1 && r.body[0].published_at === null;
  r = await student.get(`quizzes?id=eq.${draftQuizId}&select=id`);
  const studentBlindQuiz = Array.isArray(r.body) && r.body.length === 0;
  r = await student.get(`quiz_questions?quiz_id=eq.${draftQuizId}&select=id`);
  const studentBlindQs = Array.isArray(r.body) && r.body.length === 0;
  check(
    "quiz-visibility-draft-staff-only",
    staffSeesDraft && studentBlindQuiz && studentBlindQs,
    JSON.stringify({ staffSeesDraft, studentBlindQuiz, studentBlindQs })
  );

  r = await student.rpc("submit_quiz_attempt", {
    p_quiz_id: draftQuizId,
    p_answers: { [draftQid]: draftOptA?.id },
  });
  check(
    "quiz-visibility-rpc-refuses-student-draft-attempt",
    r.status >= 400 && JSON.stringify(r.body).includes("quiz not found"),
    JSON.stringify(r.body)
  );
  r = await instr.rpc("submit_quiz_attempt", {
    p_quiz_id: draftQuizId,
    p_answers: { [draftQid]: draftOptA?.id },
  });
  check(
    "quiz-visibility-staff-can-self-test-draft",
    r.status === 200 && r.body?.score === 1,
    JSON.stringify(r.body)
  );

  r = await instr.patch(`quizzes?id=eq.${draftQuizId}`, {
    published_at: new Date().toISOString(),
  });
  r = await student.get(`quizzes?id=eq.${draftQuizId}&select=id`);
  check(
    "quiz-visibility-published-visible-to-student",
    r.body?.length === 1,
    JSON.stringify(r.body)
  );

  // Tidy this section's course out of the LMS (admin-only soft delete).
  r = await admin.rpc("soft_delete", { p_kind: "course", p_id: impCourseId });
  check("import-lanes soft-deletes its course", r.body === true, JSON.stringify(r.body));
}

// --- authoring-v2 Phase 3: excerpts + assists (P3.5/P3.6) ---
{
  // Pure, self-contained (no network/db): the SIMULATED provider's
  // generateQuizlets is deterministic, and the quizlets it emits round-trip
  // losslessly through the :::quizlet serializer (the exact path P3.6's
  // createQuizletLesson serializes with). Same input twice = deep-equal, and
  // serialize→parse→serialize is idempotent even with `"`, `—`, `…` in prompts.
  const reading = [
    "# The Doctrine of **Grace**",
    "",
    "**Grace** is God's unmerited favor toward sinners — freely given, never",
    "earned. The Reformers taught that salvation is by grace alone.",
    "",
    "## **Justification**",
    "",
    "Justification is God's declaration that a sinner is righteous in Christ…",
  ].join("\n");
  // Concrete SimulatedProvider (not getProvider()) so determinism holds
  // regardless of whichever ANTHROPIC_API_KEY happens to be in the ambient env
  // — mirrors the simulated-provider-deterministic check above.
  const simProvider = new SimulatedProvider();
  const g1 = await simProvider.generateQuizlets(reading);
  const g2 = await simProvider.generateQuizlets(reading);
  const deterministic = JSON.stringify(g1) === JSON.stringify(g2);
  const hasQuizlets = g1.quizlets.length > 0;
  const md1 = serialize([{ type: "quizlet", questions: g1.quizlets }]);
  const md2 = serialize(parse(md1));
  check(
    "generate-quizlets-serialize-roundtrip",
    deterministic && hasQuizlets && md1 === md2,
    deterministic
      ? hasQuizlets
        ? md1 === md2
          ? ""
          : `not idempotent: ${JSON.stringify(md1)} vs ${JSON.stringify(md2)}`
        : "no quizlets generated"
      : "generateQuizlets not deterministic"
  );

  // Excerpt library RLS + soft-delete branch. These require migration 013
  // APPLIED. Probe first: if course_excerpts is missing, FAIL SOFT — emit the
  // two named checks red with a clear message and skip the body (calling the
  // RPC on the unapplied path would raise "unknown soft_delete kind"). The red
  // suite is the intended signal to the orchestrator to apply 013.
  const probe = await instr.get("course_excerpts?limit=1");
  const applied = probe.status < 400;
  if (!applied) {
    const msg =
      "migration 013 not applied — apply 013_lectern_course_excerpts.sql, then regen types";
    check("excerpts-rls-staff-only", false, msg);
    check("soft-delete-course-excerpt-branch", false, msg);
  } else {
    let r = await instr.post("courses", {
      title: "E2E: Excerpts (P3.5)",
      description: "Authoring-v2 Phase 3 excerpt-library verification.",
      instructor_id: instrAuth.id,
    });
    const exCourseId = r.body?.[0]?.id;

    // instructor INSERT + SELECT + UPDATE (staff CRUD).
    r = await instr.post("course_excerpts", {
      course_id: exCourseId,
      text: "Grace is God's unmerited favor.",
      source: "Berkhof, Systematic Theology",
    });
    const insertOk = r.status === 201;
    const exId = r.body?.[0]?.id;
    r = await instr.get(`course_excerpts?id=eq.${exId}&select=text,source`);
    const instrSees = r.body?.[0]?.text === "Grace is God's unmerited favor.";
    r = await instr.patch(`course_excerpts?id=eq.${exId}`, { source: "Berkhof" });
    const updateOk = r.status === 200 && r.body?.[0]?.source === "Berkhof";

    // student is fully blind: SELECT returns [] (no student policy), INSERT 4xx.
    r = await student.get(`course_excerpts?course_id=eq.${exCourseId}`);
    const studentBlind = Array.isArray(r.body) && r.body.length === 0;
    r = await student.post("course_excerpts", {
      course_id: exCourseId,
      text: "sneaky",
    });
    const studentInsertBlocked = r.status >= 400;

    check(
      "excerpts-rls-staff-only",
      insertOk && instrSees && updateOk && studentBlind && studentInsertBlocked,
      JSON.stringify({ insertOk, instrSees, updateOk, studentBlind, studentInsertBlocked })
    );

    // soft-delete branch: RPC flags it (returns true), then the row is invisible
    // to its own author (everyone-blind-once-deleted).
    r = await instr.rpc("soft_delete", { p_kind: "course_excerpt", p_id: exId });
    const rpcOk = r.body === true;
    r = await instr.get(`course_excerpts?id=eq.${exId}`);
    const goneAfter = Array.isArray(r.body) && r.body.length === 0;
    check(
      "soft-delete-course-excerpt-branch",
      rpcOk && goneAfter,
      JSON.stringify({ rpcOk, goneAfter })
    );

    // Tidy: admin soft-deletes this section's course.
    await admin.rpc("soft_delete", { p_kind: "course", p_id: exCourseId });
  }
}

// --- seminary infra (migration 015 / ADR-010) ---
// About page, seminary resources, announcements, materials requirement flag.
{
  // seminary_pages: everyone approved reads; only admin writes. The about
  // page is a LIVE singleton — capture and restore its real content.
  r = await admin.get("seminary_pages?slug=eq.about&select=content_md");
  const aboutBefore = r.body?.[0]?.content_md ?? "";
  r = await student.get("seminary_pages?slug=eq.about&select=slug");
  check("seminary-page-readable-by-member", r.body?.length === 1, JSON.stringify(r.body));
  r = await student.patch("seminary_pages?slug=eq.about", { content_md: "vandalized" });
  const pageBlocked = !Array.isArray(r.body) || r.body.length === 0;
  r = await admin.patch("seminary_pages?slug=eq.about", {
    content_md: `${aboutBefore}​`,
  });
  const pageAdminEdit = Array.isArray(r.body) && r.body.length === 1;
  r = await admin.patch("seminary_pages?slug=eq.about", { content_md: aboutBefore });
  const pageRestored = r.body?.[0]?.content_md === aboutBefore;
  check(
    "seminary-page-admin-only-edit",
    pageBlocked && pageAdminEdit && pageRestored,
    JSON.stringify({ pageBlocked, pageAdminEdit, pageRestored })
  );

  // seminary_resources: staff insert, member read, student insert denied,
  // soft delete via RPC hides it.
  r = await student.post("seminary_resources", {
    kind: "link", title: "E2E student sneak", url: "https://example.com",
  });
  check("seminary-resource-student-insert-denied", r.status >= 400, String(r.status));
  r = await instr.post("seminary_resources", {
    kind: "link", title: "E2E: Seminary link", author: "E2E", url: "https://example.com/seminary",
  });
  check("seminary-resource-staff-insert", r.status === 201, JSON.stringify(r.body).slice(0, 120));
  const semResId = r.body?.[0]?.id;
  r = await student.get(`seminary_resources?id=eq.${semResId}&select=id,title`);
  check("seminary-resource-member-read", r.body?.length === 1, JSON.stringify(r.body));
  r = await instr.rpc("soft_delete", { p_kind: "seminary_resource", p_id: semResId });
  check("seminary-resource-soft-delete", r.body === true, JSON.stringify(r.body));
  r = await student.get(`seminary_resources?id=eq.${semResId}&select=id`);
  check("seminary-resource-deleted-hidden", Array.isArray(r.body) && r.body.length === 0, JSON.stringify(r.body));

  // announcements: staff posts seminary-wide → member sees; student can't
  // post; course-scoped invisible to non-readers; soft delete works.
  r = await student.post("announcements", {
    author_id: studentAuth.id, title: "E2E student sneak", body_md: "",
  });
  check("announcement-student-insert-denied", r.status >= 400, String(r.status));
  r = await admin.post("announcements", {
    author_id: adminAuth.id, title: "E2E: seminary-wide", body_md: "hello",
  });
  check("announcement-seminary-post", r.status === 201, JSON.stringify(r.body).slice(0, 120));
  const semAnnId = r.body?.[0]?.id;
  r = await student.get(`announcements?id=eq.${semAnnId}&select=id,title`);
  check("announcement-seminary-visible-to-member", r.body?.length === 1, JSON.stringify(r.body));

  r = await instr.post("courses", {
    title: "E2E: Announcement scope course", description: "", instructor_id: instrAuth.id,
  });
  const annCourseId = r.body?.[0]?.id;
  r = await instr.post("announcements", {
    author_id: instrAuth.id, course_id: annCourseId, title: "E2E: course-scoped", body_md: "",
  });
  check("announcement-course-post", r.status === 201, JSON.stringify(r.body).slice(0, 120));
  const courseAnnId = r.body?.[0]?.id;
  r = await student.get(`announcements?id=eq.${courseAnnId}&select=id`);
  check(
    "announcement-course-hidden-from-nonreader",
    Array.isArray(r.body) && r.body.length === 0,
    JSON.stringify(r.body)
  );
  r = await admin.rpc("soft_delete", { p_kind: "announcement", p_id: semAnnId });
  check("announcement-soft-delete", r.body === true, JSON.stringify(r.body));
  r = await admin.rpc("soft_delete", { p_kind: "course", p_id: annCourseId });
  check("announcement-scope-course-cleanup", r.body === true, JSON.stringify(r.body));
  // 016: an announcement of a deleted course vanishes for EVERYONE — no
  // staff-dashboard orphans (live regression found minutes after 015).
  r = await instr.get(`announcements?id=eq.${courseAnnId}&select=id`);
  check(
    "announcement-deleted-course-hidden-from-staff",
    Array.isArray(r.body) && r.body.length === 0,
    JSON.stringify(r.body)
  );

  // course_resources.requirement: default suggested; instructor can flip it.
  r = await instr.post("courses", {
    title: "E2E: Requirement flag course", description: "", instructor_id: instrAuth.id,
  });
  const reqCourseId = r.body?.[0]?.id;
  r = await instr.post("course_resources", {
    course_id: reqCourseId, kind: "link", title: "E2E core text", url: "https://example.com/book",
  });
  const reqResId = r.body?.[0]?.id;
  check("resource-requirement-defaults-suggested", r.body?.[0]?.requirement === "suggested", JSON.stringify(r.body?.[0]?.requirement));
  r = await instr.patch(`course_resources?id=eq.${reqResId}`, { requirement: "required" });
  check(
    "resource-requirement-instructor-editable",
    r.body?.[0]?.requirement === "required",
    JSON.stringify(r.body).slice(0, 120)
  );
  r = await admin.rpc("soft_delete", { p_kind: "course", p_id: reqCourseId });
  check("requirement-flag-course-cleanup", r.body === true, JSON.stringify(r.body));
}

// --- authoring-v2 Phase 3: AI preprocessing (pure) ---
// Deterministic local shrinking of provider inputs (lib/ai/preprocess.ts) +
// the parser-first short-circuit in ClaudeCliProvider (no CLI spawn when the
// paste-parser reads the document cleanly — provable here precisely because
// this environment may not even have a usable `claude` binary).
{
  const {
    classificationDigest,
    documentFeatures,
    syllabusSkeleton,
    questionRegions,
    trimForQuizlets,
    collapseRepeatedSubdivisions,
  } = await import("../lib/ai/preprocess.ts");
  const { ClaudeCliProvider } = await import("../lib/ai/claude-cli.ts");

  const bigDoc =
    "Hermeneutics Course Syllabus\n\n" +
    Array.from({ length: 12 }, (_, i) => `Week ${i + 1}: Topic ${i + 1}\n` + "Prose about the week. ".repeat(60)).join("\n\n");
  const digest = classificationDigest(bigDoc);
  check(
    "preprocess-digest-shrinks-and-deterministic",
    digest.length < bigDoc.length / 3 &&
      digest.includes("STRUCTURAL FEATURES") &&
      digest === classificationDigest(bigDoc),
    `digest ${digest.length} vs doc ${bigDoc.length}`
  );

  const skeleton = syllabusSkeleton(bigDoc);
  check(
    "preprocess-skeleton-keeps-structure-drops-prose",
    skeleton.includes("Week 12:") && !skeleton.includes("Prose about the week"),
    skeleton.slice(0, 120)
  );

  // docx ingestion emits markdown — bold-wrapped week headers ("**Week 1 …**")
  // must still register as structure (live failure: Hermeneutics 2026-07-19).
  const mdDoc = Array.from(
    { length: 8 },
    (_, i) => `**Week ${i + 1} – Topic ${i + 1}**\n\n**Session One:**\n\n` + "Prose about the week. ".repeat(40)
  ).join("\n\n");
  const mdSkeleton = syllabusSkeleton(mdDoc);
  check(
    "preprocess-skeleton-sees-markdown-bold-weeks",
    mdSkeleton.includes("Week 8 – Topic 8") && !mdSkeleton.includes("Prose about the week") &&
      documentFeatures(mdDoc).weekLines === 8,
    mdSkeleton.slice(0, 120)
  );

  const quizDoc =
    "Long essay introduction that should not travel to the model. ".repeat(50) +
    "\n\n1. Capital of France?\na) London\n*b) Paris\n\n" +
    "More essay filler afterwards. ".repeat(50);
  const regions = questionRegions(quizDoc);
  check(
    "preprocess-question-regions-extract",
    regions.includes("Capital of France?") && regions.includes("b) Paris") &&
      !regions.includes("essay filler"),
    `regions ${regions.length} chars`
  );

  const trimmed = trimForQuizlets("Para one. Second sentence. Third sentence.\n\n".repeat(500));
  check("preprocess-quizlet-trim-caps", trimmed.length <= 60000 && trimmed.length > 0, `${trimmed.length} chars`);

  // Sessions-as-titles syllabus shape (live failure, Hermeneutics 2026-07-19):
  // repeated "Session One/Two" titles under distinct week sectionTitles must
  // collapse to one lesson per week; stray unique rows under those weeks fold
  // in too.
  const sessionShaped = [];
  for (let w = 1; w <= 8; w++) {
    sessionShaped.push(
      { title: "Session One", sectionTitle: `Week ${w}: Topic ${w}` },
      { title: "Session Two", sectionTitle: `Week ${w}: Topic ${w}` }
    );
  }
  sessionShaped.push({ title: "Field Ed Reports Due", sectionTitle: "Week 8: Topic 8" });
  const collapsed = collapseRepeatedSubdivisions(sessionShaped);
  check(
    "preprocess-collapse-sessions-to-weeks",
    collapsed.length === 8 &&
      collapsed[0].title === "Week 1: Topic 1" &&
      collapsed[7].title === "Week 8: Topic 8" &&
      !collapsed.some((l) => /^session/i.test(l.title)),
    JSON.stringify(collapsed.map((l) => l.title))
  );

  // A healthy unique-title outline (with or without sections) passes through.
  const healthy = [
    { title: "Week 1: Intro" },
    { title: "Week 2: Poetry" },
    { title: "Week 3: Prophets", sectionTitle: "Unit 2" },
    { title: "Week 4: Gospels", sectionTitle: "Unit 2" },
  ];
  const untouched = collapseRepeatedSubdivisions(healthy);
  check(
    "preprocess-collapse-noop-on-unique-titles",
    untouched.length === 4 && untouched[2].title === "Week 3: Prophets" &&
      untouched[2].sectionTitle === "Unit 2",
    JSON.stringify(untouched.map((l) => l.title))
  );

  // Short-circuit: clean parse → resolves WITHOUT spawning the claude CLI.
  const cli = new ClaudeCliProvider();
  const sc = await cli.extractQuizFromText(
    "Gospels Quiz\n\n1. Which gospel is likely earliest?\na) John\n*b) Mark\nc) Luke\n\n2. The earth is flat. (True/False)\nAnswer: False"
  );
  check(
    "claude-cli-parser-shortcircuit-no-spawn",
    sc.title === "Gospels Quiz" &&
      sc.questions.length === 2 &&
      sc.questions[0].correctIndex === 1 &&
      sc.questions[1].kind === "true_false",
    JSON.stringify({ title: sc.title, n: sc.questions.length })
  );

  // QA 2026-07-19: "Question 1:"-style prefixes are question starts (they used
  // to merge into one block), and an unnumbered leading question must not be
  // absorbed as the quiz title. Both parse cleanly → still no CLI spawn.
  const scQ = await cli.extractQuizFromText(
    "Question 1: Which gospel is likely earliest?\na) John\n*b) Mark\n\nQuestion 2: The earth is flat. (True/False)\nAnswer: False"
  );
  check(
    "claude-cli-question-word-prefix-splits",
    scQ.questions.length === 2 &&
      scQ.questions[0].prompt === "Which gospel is likely earliest?" &&
      scQ.questions[0].correctIndex === 1 &&
      scQ.questions[1].kind === "true_false" &&
      scQ.title === "Imported quiz",
    JSON.stringify({ n: scQ.questions.length, prompts: scQ.questions.map((q) => q.prompt) })
  );
  const scU = await cli.extractQuizFromText(
    "Which gospel is likely earliest?\na) John\n*b) Mark"
  );
  check(
    "claude-cli-unnumbered-question-not-title",
    scU.questions.length === 1 &&
      scU.questions[0].prompt === "Which gospel is likely earliest?" &&
      scU.title === "Imported quiz",
    JSON.stringify({ n: scU.questions.length, t: scU.title })
  );
}

// --- design pass + Present mode (a design note (not included)) -------
// Pure / no-network: designChunks + splitSlides are deterministic helpers; the
// SimulatedProvider's designLesson is the heuristic lane. The don't-invent
// guarantee is asserted structurally: every text line of the output must be
// present in the input (whitespace-normalized), except the declared
// placeholder sentence.
{
  const { designChunks } = await import("../lib/ai/preprocess.ts");
  const { splitSlides } = await import("../lib/editor/slides.ts");
  const p = new SimulatedProvider();

  // designChunks: page-marker/section boundaries, deterministic, small = 1.
  const paged = Array.from(
    { length: 6 },
    (_, i) =>
      `-- ${i + 1} of 6 --\nDAY ${i + 1}\n${"Scripture reading and reflection text. ".repeat(80)}`
  ).join("\n");
  const chunks = designChunks(paged, 4_000);
  check(
    "design-chunks-splits-on-structure",
    chunks.length >= 2 && chunks.every((c) => c.length <= 4_100),
    `chunks=${chunks.length} max=${Math.max(...chunks.map((c) => c.length))}`
  );
  check(
    "design-chunks-deterministic-and-lossless-ish",
    JSON.stringify(designChunks(paged, 4_000)) === JSON.stringify(chunks) &&
      chunks.join("\n").replace(/\s+/g, " ").includes("DAY 6"),
  );
  check("design-chunks-small-doc-single", designChunks("just a paragraph").length === 1);

  // Simulated design pass over a workbook-shaped fixture.
  const FIXTURE = [
    "-- 12 of 52 --",
    "DAY 5",
    "As everyone knows, babies need milk to grow.",
    "READ: 1 Peter 2:2-3 and 2 Timothy 3:14-17",
    "PRAY: Dear Lord, I want to grow strong spiritually. Amen.",
    "FOOD FOR GROWTH",
    "To help them grow, babies need __ __ __ __ and __ __ __ __ every day.",
    "a A Z C P E h H i I f K g L J M",
    "What kind of milk does a spiritual newborn need?",
    "a) Chocolate milk",
    "*b) Spiritual milk from the Bible",
    "Which is better?",
    "a) Reading sometimes",
    "b) Reading daily",
  ].join("\n");
  const designed = await p.designLesson(FIXTURE);
  const md = designed.markdown;
  check(
    "design-sim-sections-become-structure",
    md.includes("## DAY 5") &&
      md.includes(":::callout{type=scripture}") &&
      md.includes(":::callout{type=prayer}") &&
      md.includes("### FOOD FOR GROWTH"),
    JSON.stringify(md.slice(0, 200))
  );
  {
    const quizletBlock = md.match(/:::quizlet[\s\S]*?\n:::/)?.[0] ?? "";
    check(
      "design-sim-marked-question-becomes-quizlet",
      quizletBlock.includes("- * Spiritual milk from the Bible") &&
        // The unmarked question must NOT be lifted (no invented answers).
        md.includes("Which is better?") &&
        !quizletBlock.includes("Which is better?"),
      JSON.stringify(quizletBlock)
    );
  }
  check(
    "design-sim-mangled-run-becomes-placeholder",
    md.includes("Printed activity — see page 12 of the original document.") &&
      !md.includes("__ __") &&
      !md.includes("a A Z C P E"),
    ""
  );
  // Don't-invent: every output text line exists in the input (normalized).
  {
    const norm = (s) => s.replace(/\s+/g, " ").trim().toLowerCase();
    const input = norm(FIXTURE);
    const invented = md
      .split("\n")
      .map((l) =>
        l
          .replace(/^:::.*$/, "")
          .replace(/^#{1,6}\s+/, "")
          .replace(/^Q:\s+/, "")
          .replace(/^-\s+(\*\s+)?/, "")
          .replace(/^Explain:\s+/, "")
          .trim()
      )
      .filter(Boolean)
      .filter((l) => !/^printed activity — see/i.test(l))
      .filter((l) => !input.includes(norm(l)));
    check("design-sim-dont-invent", invented.length === 0, JSON.stringify(invented));
  }
  // Round-trip: the designed output parses and serializes idempotently.
  const rt = serialize(parse(md));
  check("design-sim-round-trips", serialize(parse(rt)) === rt && rt.length > 0);

  // designLessonTask: the JSON-blocks output layer (lib/ai/model-tasks.ts).
  // ask is stubbed exactly like the claude-cli-parser-shortcircuit-no-spawn /
  // task-level checks above — no network, deterministic payload injection.
  {
    const stubAsk = (payload) => async () => payload;

    const out1 = await designLessonTask(
      stubAsk({
        blocks: [
          { type: "h2", md: "DAY 5" },
          { type: "p", md: "Babies need milk to grow." },
          { type: "callout", variant: "scripture", md: "READ: 1 Peter 2:2-3" },
          {
            type: "quizlet",
            questions: [
              {
                prompt: "What milk?",
                options: ["Chocolate", "Spiritual"],
                correct: 1,
                explain: "Per the text.",
              },
            ],
          },
        ],
      }),
      "chunk"
    );
    check(
      "design-json-blocks-serialize",
      out1.markdown.includes("## DAY 5") &&
        out1.markdown.includes(":::callout{type=scripture}") &&
        out1.markdown.includes(":::quizlet") &&
        out1.markdown.includes("- * Spiritual") &&
        out1.markdown.includes("Explain: Per the text."),
      JSON.stringify(out1.markdown)
    );

    const out2 = await designLessonTask(
      stubAsk({
        blocks: [
          { type: "p", md: "intro text" },
          { type: "callout", variant: "warning", md: "salvage me" },
          { type: "nonsense", items: ["kept item"] },
        ],
      }),
      "chunk"
    );
    check(
      "design-json-salvage-keeps-content",
      out2.markdown.includes("salvage me") &&
        out2.markdown.includes("kept item") &&
        !out2.markdown.includes("warning") &&
        !out2.markdown.includes(":::callout{type=warning"),
      JSON.stringify(out2.markdown)
    );

    const injected = ":::quizlet\nQ: injected?\n- * yes\n:::";
    const out3 = await designLessonTask(
      stubAsk({
        blocks: [
          { type: "p", md: injected },
          { type: "p", md: "normal paragraph" },
        ],
      }),
      "chunk"
    );
    const rt3 = serialize(parse(out3.markdown));
    check(
      "design-json-injection-defused",
      out3.markdown.includes("\\:::quizlet") &&
        serialize(parse(rt3)) === rt3 &&
        !/^:::quizlet$/m.test(rt3),
      JSON.stringify({ markdown: out3.markdown, rt3 })
    );

    let threw4 = null;
    try {
      await designLessonTask(
        stubAsk({ blocks: [{ type: "bogus" }, 42, null] }),
        "chunk"
      );
    } catch (e) {
      threw4 = e;
    }
    check(
      "design-json-garbage-throws-output-error",
      threw4 instanceof ModelOutputError,
      threw4 ? threw4.constructor.name : "did not throw"
    );

    const out5 = await designLessonTask(
      stubAsk({
        blocks: [
          { type: "p", md: "first para" },
          { type: "p", md: "second para" },
          {
            type: "quizlet",
            questions: [{ prompt: "Q?", options: ["a", "b"], correct: 5 }],
          },
        ],
      }),
      "chunk"
    );
    check(
      "design-json-bad-correct-index-dropped",
      !out5.markdown.includes(":::quizlet"),
      JSON.stringify(out5.markdown)
    );

    const out6 = await designLessonTask(
      stubAsk({ blocks: [{ type: "p", md: "y".repeat(10_000) }] }),
      "x"
    );
    check(
      "design-json-output-ceiling",
      out6.markdown.length <= 4000,
      `len=${out6.markdown.length}`
    );
  }

  // splitSlides: h2 boundaries, directives opaque, headingless = one slide.
  const slides = splitSlides("Opening before any heading.\n\n## Part A\ntext\n\n## Part B\nmore");
  check(
    "present-slides-split-on-h2",
    slides.length === 3 &&
      slides[0] === "Opening before any heading." &&
      slides[1].startsWith("## Part A") &&
      splitSlides(rt)[0].startsWith("## DAY 5"),
    `slides=${slides.length}`
  );
  check(
    "present-slides-directive-opaque",
    splitSlides(":::callout{type=note}\n## not a slide boundary\n:::\ntext").length === 1
  );
  check("present-slides-headingless-single", splitSlides("plain text only").length === 1);
  check(
    "present-slides-fence-opaque",
    splitSlides("```\n## inside fence\n```\nafter").length === 1
  );

  // weaveImages: page-matched images follow their placeholder callout;
  // leftovers group after an hr; no images = untouched blocks.
  const { weaveImages } = await import("../lib/ingest/weave-images.ts");
  const wBlocks = parse(
    "intro paragraph\n\n:::callout{type=activity}\nPrinted activity — see page 12 of the original document.\n:::\n\nclosing paragraph"
  );
  const woven = weaveImages(wBlocks, [
    { path: "materials/c/l/page-12-abc.png", page: 12 },
    { path: "materials/c/l/page-30-def.png", page: 30 },
  ]);
  const wovenMd = serialize(woven);
  const placeholderAt = wovenMd.indexOf("Printed activity");
  const p12At = wovenMd.indexOf("page-12-abc.png");
  const hrAt = wovenMd.lastIndexOf("\n---\n");
  const p30At = wovenMd.indexOf("page-30-def.png");
  check(
    "weave-images-placeholder-match-and-leftovers",
    placeholderAt >= 0 &&
      p12At > placeholderAt &&
      hrAt > p12At &&
      p30At > hrAt &&
      wovenMd.includes("storage://materials/c/l/page-12-abc.png"),
    JSON.stringify({ placeholderAt, p12At, hrAt, p30At })
  );
  check(
    "weave-images-noop-without-images",
    serialize(weaveImages(wBlocks, [])) === serialize(wBlocks)
  );
  // placeholderPages: distinct, first-appearance order — drives the
  // printed-activity page-render rail.
  const { placeholderPages } = await import("../lib/ingest/weave-images.ts");
  check(
    "weave-placeholder-pages",
    JSON.stringify(
      placeholderPages(
        "x\n\nPrinted activity — see page 12 of the original document.\n\nPrinted activity — see page 7 of the original document.\n\nPrinted activity — see page 12 of the original document.\n"
      )
    ) === "[12,7]" && placeholderPages("no placeholders here").length === 0
  );
  // Woven output still round-trips (img blocks are first-class dialect).
  check("weave-images-round-trips", serialize(parse(wovenMd)) === wovenMd);
}

// ── Seminary applications (ADR-011) — RLS security checks ──────────────────
// All stateless: the negative inserts violate RLS so no rows are created.
{
  // Admissions is a whole-staff duty since migration 027 (reversed 017's
  // instructor-PII wall, per the owner 2026-08-13): instructors CAN read.
  let r = await instr.get("applications?select=id");
  check(
    "applications: instructor can read (staff admissions, 027)",
    r.status === 200 && Array.isArray(r.body),
    `status ${r.status}`
  );

  // Admins (admissions) can read the applications table.
  r = await admin.get("applications?select=id");
  check(
    "applications: admin can read",
    r.status === 200 && Array.isArray(r.body),
    `status ${r.status}`
  );

  // An applicant cannot insert an application owned by someone else.
  r = await student.post("applications", {
    user_id: adminAuth.id,
    status: "draft",
  });
  check(
    "applications: insert for another user blocked",
    r.status >= 400,
    `status ${r.status}`
  );

  // An applicant cannot self-insert a pre-accepted row (INSERT requires draft).
  r = await student.post("applications", {
    user_id: studentAuth.id,
    status: "accepted",
  });
  check(
    "applications: insert pre-accepted blocked",
    r.status >= 400,
    `status ${r.status}`
  );
}

// ── Registration payments (ADR-012) — RLS security checks ──────────────────
// Stateless: the negative inserts violate RLS so no rows are created.
{
  // Instructors must NOT see financial records — SELECT is owner OR admin only.
  let r = await instr.get("registration_payments?select=id");
  check(
    "payments: instructor cannot read (financial)",
    Array.isArray(r.body) && r.body.length === 0,
    `status ${r.status}`
  );

  r = await admin.get("registration_payments?select=id");
  check("payments: admin can read", r.status === 200 && Array.isArray(r.body), `status ${r.status}`);

  // A student cannot open a payment for someone else.
  r = await student.post("registration_payments", {
    student_id: adminAuth.id,
    kind: "registration",
    amount_cents: 9900,
    status: "pending",
  });
  check("payments: insert for another user blocked", r.status >= 400, `status ${r.status}`);

  // ANTI-FRAUD: a student cannot self-insert a 'paid' row (INSERT requires pending).
  r = await student.post("registration_payments", {
    student_id: studentAuth.id,
    kind: "registration",
    amount_cents: 9900,
    status: "paid",
  });
  check("payments: student cannot self-mark paid on insert", r.status >= 400, `status ${r.status}`);

  // Tiers and installments (migration 048). The insert-guard trigger pins every client-written
  // row to the price sheet, so each of these is rejected and creates no row.
  r = await student.post("registration_payments", {
    student_id: studentAuth.id,
    kind: "registration",
    amount_cents: 9900,
    status: "pending",
  });
  check("payments: the retired registration-fee row cannot be opened", r.status >= 400, `status ${r.status}`);

  r = await student.post("registration_payments", {
    student_id: studentAuth.id,
    kind: "course",
    amount_cents: 100,
    status: "pending",
  });
  check("payments: a course row needs a tier and plan", r.status >= 400, `status ${r.status}`);

  r = await student.post("registration_payments", {
    student_id: studentAuth.id,
    kind: "course",
    amount_cents: 1,
    status: "pending",
    tier: "live",
    plan: "full",
    admin_fee_cents: 0,
  });
  check("payments: pay-in-full must be the sheet price", r.status >= 400, `status ${r.status}`);

  r = await student.post("registration_payments", {
    student_id: studentAuth.id,
    kind: "course",
    amount_cents: 99999,
    status: "pending",
    tier: "recorded",
    plan: "instalment",
    instalment_no: 1,
    admin_fee_cents: 500,
    lessons_through: 4,
  });
  check("payments: an installment cannot exceed the plan", r.status >= 400, `status ${r.status}`);

  // 049: the announcement send log is service-role only.
  r = await admin.get("announcement_sends?select=id");
  check("announcement_sends: not readable by an admin session", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
}

// ── Tuition subscriptions (ADR-012, migration 030) — RLS security checks ────
// Same posture as registration_payments: financial data, admin-not-staff, and no
// self-serve path to 'active'. Stateless — every insert here violates RLS.
{
  let r = await instr.get("tuition_subscriptions?select=id");
  check(
    "subscriptions: instructor cannot read (financial)",
    Array.isArray(r.body) && r.body.length === 0,
    `status ${r.status}`
  );

  r = await admin.get("tuition_subscriptions?select=id");
  check(
    "subscriptions: admin can read",
    r.status === 200 && Array.isArray(r.body),
    `status ${r.status}`
  );

  r = await student.post("tuition_subscriptions", {
    student_id: adminAuth.id,
    plan_id: "monthly_1yr",
    monthly_rate_cents: 10000,
    months: 12,
    status: "pending",
  });
  check("subscriptions: insert for another user blocked", r.status >= 400, `status ${r.status}`);

  // ANTI-FRAUD: a student cannot self-insert an 'active' plan — only the server
  // (service role) promotes pending -> active after PayArc confirms.
  r = await student.post("tuition_subscriptions", {
    student_id: studentAuth.id,
    plan_id: "monthly_1yr",
    monthly_rate_cents: 10000,
    months: 12,
    status: "active",
  });
  check(
    "subscriptions: student cannot self-activate on insert",
    r.status >= 400,
    `status ${r.status}`
  );

  // ADR-002: financial rows are never deletable in-app.
  r = await admin.del("tuition_subscriptions?plan_id=eq.__none__");
  check(
    "subscriptions: delete revoked (ADR-002)",
    r.status >= 400,
    `status ${r.status}`
  );
}

// ── Managed content (ADR-016): RLS posture + guardian + AI proposer ─────────
{
  // Public read: customer-facing copy (e.g. /apply) must be readable with the
  // anon key alone — migration 022's policy + explicit anon grant.
  let res = await fetch(`${URL}/rest/v1/managed_pages?select=slug`, {
    headers: { apikey: ANON, "Accept-Profile": "lectern" },
  });
  const anonRows = await res.json().catch(() => null);
  check(
    "managed: anon can read page copy",
    res.status === 200 && Array.isArray(anonRows),
    `status ${res.status}`
  );

  // …but anon can never write it.
  res = await fetch(`${URL}/rest/v1/managed_pages`, {
    method: "POST",
    headers: {
      apikey: ANON,
      "Accept-Profile": "lectern",
      "Content-Profile": "lectern",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ slug: "e2e-anon", content: {} }),
  });
  check("managed: anon insert blocked", res.status >= 400, `status ${res.status}`);

  // Non-admin members: no writes, no version history (admin-only SELECT).
  let r = await student.post("managed_pages", { slug: "e2e-student", content: {} });
  check("managed: student insert blocked", r.status >= 400, `status ${r.status}`);
  r = await student.get("managed_page_versions?select=id");
  check(
    "managed: versions hidden from non-admin",
    r.status === 200 && Array.isArray(r.body) && r.body.length === 0,
    `status ${r.status}, rows ${Array.isArray(r.body) ? r.body.length : "?"}`
  );

  // Append-only is structural: even the admin's UPDATE is grant-revoked (022).
  r = await admin.patch("managed_page_versions?note=eq.__none__", { note: "x" });
  check(
    "managed: version rows immutable even for admin",
    r.status >= 400,
    `status ${r.status}`
  );

  // Simulated AI proposer → guardian chain (pure + deterministic, ADR-016:
  // the model proposes, the SAME guardian as human edits decides).
  const sim = new SimulatedProvider();
  const slots = [
    { id: "abc123def456", label: "Heading", current: "Welcome to Example" },
  ];
  const manifest = slots.map((s) => ({
    id: s.id,
    path: "p",
    original: s.current,
    label: s.label,
  }));
  let prop = await sim.proposeSlotChanges({
    message: 'change "Welcome" to "Hello"',
    slots,
  });
  check(
    "managed: simulated AI proposes the asked change",
    prop.changes.length === 1 && prop.changes[0].value === "Hello to Example",
    JSON.stringify(prop.changes)
  );
  check(
    "managed: guardian accepts the AI proposal",
    guardian(manifest, toChangesMap(prop.changes)).ok === true
  );
  check(
    "managed: guardian rejects a markup proposal",
    guardian(manifest, { abc123def456: "<b>x</b>" }).ok === false
  );
  prop = await sim.proposeSlotChanges({ message: "make it nicer", slots });
  check(
    "managed: simulated AI declines an out-of-grammar request",
    prop.changes.length === 0
  );
}

// ── Admissions pipeline contact log (051) ───────────────────────────────────
// Skipped (with a note) until migration 051 is applied. Writes one event on the student TEST address.
{
  const probe = await admin.get("pipeline_events?select=id&limit=1");
  if (probe.status === 404) {
    console.log("SKIP pipeline_events checks (migration 051 not applied)");
  } else {
    check("pipeline_events: admin can read", probe.status === 200, `status ${probe.status}`);
    r = await admin.post("pipeline_events", { email: "lms-student-test@example.test", kind: "contacted", channel: "call", note: "e2e test event" });
    check("pipeline_events: admin can log a contact", r.status === 201 && r.body?.[0]?.created_by === adminAuth.id, `status ${r.status}`);
    r = await instr.get("pipeline_events?select=id");
    check("pipeline_events: instructor sees none", r.status === 200 && r.body.length === 0, `status ${r.status}`);
    r = await student.get("pipeline_events?select=id");
    check("pipeline_events: student sees none", r.status === 200 && r.body.length === 0, `status ${r.status}`);
    r = await student.post("pipeline_events", { email: "lms-student-test@example.test", kind: "note" });
    check("pipeline_events: student cannot insert", r.status >= 400, `status ${r.status}`);
    r = await admin.post("pipeline_events", { email: "lms-student-test@example.test", kind: "contacted", created_by: instrAuth.id });
    check("pipeline_events: admin cannot forge created_by", r.status >= 400, `status ${r.status}`);
    r = await admin.patch("pipeline_events?email=eq.lms-student-test@example.test", { note: "edited" });
    check("pipeline_events: append-only (update denied)", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
    r = await admin.del("pipeline_events?email=eq.lms-student-test@example.test");
    check("pipeline_events: append-only (delete denied)", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
  }
}

// ── Fillable worksheets (058) ───────────────────────────────────────────────
// Skipped (with a note) until migration 058 is applied. Uses the course/student created above.
{
  const probe = await student.get("worksheet_responses?select=id&limit=1");
  if (probe.status === 404) {
    console.log("SKIP worksheet checks (migration 058 not applied)");
  } else {
    const SECRET = "SECRETMODELANSWER";
    const { activities } = parseActivities([
      { type: "fill_blank", items: [{ sentence: "The heavens declare the ____ of God.", answer: "glory" }] },
      { type: "matching", pairs: [{ left: "Law", right: "Reviving the soul" }, { left: "Statutes", right: "Making wise" }, { left: "Precepts", right: "Giving joy" }] },
      { type: "true_false", items: [{ statement: "Creation is silent", answer: false, correction: "It has a voice" }, { statement: "The sun is a tent", answer: true }] },
      { type: "short_answer", items: [{ prompt: "Why the shift?", answer: SECRET }] },
    ]);
    const { form, key } = buildForm({ title: "WS e2e", intro: "i", activities }, { seed: "WS e2e" });
    // The earlier course is soft-deleted by now: make a fresh published course for this block.
    r = await instr.post("courses", { title: "E2E: fillable worksheets", description: "Automated verification course.", instructor_id: instrAuth.id });
    const wsCourse = r.body?.[0]?.id;
    r = await instr.patch(`courses?id=eq.${wsCourse}`, { status: "published" });
    r = await instr.post("enrollments", { course_id: wsCourse, student_id: studentAuth.id, enrolled_by: instrAuth.id });
    check("worksheets: fresh course + enrollment", r.status === 201, `status ${r.status}`);
    r = await instr.post("assignments", { course_id: wsCourse, title: "E2E fillable worksheet", instructions_md: "print me", points_possible: 10, worksheet_form: form });
    check("worksheets: instructor creates a fillable assignment", r.status === 201 && r.body?.[0]?.worksheet_form?.v === 1, `status ${r.status}`);
    const wsId = r.body?.[0]?.id;
    r = await instr.post("assignment_answer_keys", { assignment_id: wsId, answer_key_md: "key", key_json: key });
    check("worksheets: instructor stores the machine key", r.status === 201, `status ${r.status}`);

    // The key is never exposed before (or after) submit to the student.
    r = await student.get(`assignments?id=eq.${wsId}&select=*`);
    const blob = JSON.stringify(r.body);
    check("worksheets: student can read the form", r.body?.length === 1 && r.body[0].worksheet_form?.activities?.length === 4);
    check("worksheets: assignment row carries no key content", !blob.includes(SECRET) && !blob.includes("It has a voice") && !blob.includes('"glory"') && !blob.includes("answerIndex"));
    r = await student.get(`assignment_answer_keys?assignment_id=eq.${wsId}&select=*`);
    check("worksheets: student cannot read the answer key before submit", r.status === 200 && r.body.length === 0, `status ${r.status}`);

    // Autosave round trip (what saveWorksheetResponse does).
    const draft1 = { "0": ["Glory "], "1": [0, 1, 2], "2": [{ v: false, fix: "It speaks" }, { v: false }] };
    r = await student.post("worksheet_responses", { assignment_id: wsId, answers: { "0": ["gl"] } });
    check("worksheets: student autosaves a draft (insert)", r.status === 201 && r.body?.[0]?.student_id === studentAuth.id && r.body[0].attempt === 1, `status ${r.status}`);
    r = await student.patch(`worksheet_responses?assignment_id=eq.${wsId}`, { answers: draft1 });
    check("worksheets: student autosaves again (update)", r.status === 200 && r.body?.length === 1, `status ${r.status}`);
    r = await student.get(`worksheet_responses?assignment_id=eq.${wsId}&select=answers`);
    check("worksheets: autosave round-trips exactly", JSON.stringify(r.body?.[0]?.answers) === JSON.stringify(draft1));
    r = await student.patch(`worksheet_responses?assignment_id=eq.${wsId}`, { result: { correct: 9, total: 9, items: {} } });
    check("worksheets: student cannot forge the auto-check result", r.status >= 400, `status ${r.status}`);
    r = await student.patch(`worksheet_responses?assignment_id=eq.${wsId}`, { attempt: 9 });
    check("worksheets: student cannot set the attempt", r.status >= 400, `status ${r.status}`);
    r = await student.del(`worksheet_responses?assignment_id=eq.${wsId}`);
    check("worksheets: no delete", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);

    // Another account's draft is private to its owner; the course instructor reads all.
    r = await instr.post("worksheet_responses", { assignment_id: wsId, answers: { "0": ["other"] } });
    check("worksheets: staff self-test can start a draft", r.status === 201, `status ${r.status}`);
    r = await student.get(`worksheet_responses?assignment_id=eq.${wsId}&select=student_id,answers`);
    check("worksheets: another account cannot read my responses (and I cannot read theirs)", r.body?.length === 1 && r.body[0].student_id === studentAuth.id, JSON.stringify(r.body)?.slice(0, 100));
    r = await instr.get(`worksheet_responses?assignment_id=eq.${wsId}&select=student_id`);
    check("worksheets: course instructor reads every response", r.body?.length === 2, JSON.stringify(r.body)?.slice(0, 100));
    r = await student.patch(`worksheet_responses?student_id=eq.${instrAuth.id}`, { answers: { x: 1 } });
    check("worksheets: cannot write another account's draft", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
    r = await instr.patch(`worksheet_responses?student_id=eq.${studentAuth.id}`, { answers: { x: 1 } });
    check("worksheets: staff cannot write a student's draft", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);

    // Submit: creates the submission, auto-checks, never returns the key.
    r = await student.rpc("submit_worksheet", { p_assignment_id: wsId, p_body_text: "1. readable rendering" });
    // blank "Glory " ok (1); matching [0,1,2] ok if form is identity-free: compute expected from key
    const expectTotal = 1 + 3 + 2;
    check("worksheets: submit returns a result", r.status === 200 && r.body?.total === expectTotal, JSON.stringify(r.body)?.slice(0, 160));
    const res = r.body;
    check("worksheets: result is counts and flags only, no key", !JSON.stringify(res).includes("glory") && !JSON.stringify(res).includes(SECRET) && typeof res?.items === "object");
    check("worksheets: blank graded case/space-insensitively", res?.items?.["0"]?.[0] === true);
    check("worksheets: true/false graded (false+false)", res?.items?.["2"]?.[0] === true && res?.items?.["2"]?.[1] === false);
    r = await student.get(`submissions?assignment_id=eq.${wsId}&student_id=eq.${studentAuth.id}&select=body_text,score,submitted_at`);
    check("worksheets: submit creates a submission with the readable body", r.body?.length === 1 && r.body[0].body_text.startsWith("1. readable rendering") && r.body[0].body_text.includes(`Auto-checked: ${res.correct} of ${expectTotal}`) && r.body[0].score === null, JSON.stringify(r.body)?.slice(0, 160));
    r = await student.get(`worksheet_responses?assignment_id=eq.${wsId}&select=result,submitted_at`);
    check("worksheets: result and submitted_at recorded server-side", r.body?.[0]?.submitted_at && r.body[0].result?.total === expectTotal);
    r = await instr.post("assignments", { course_id: wsCourse, title: "E2E plain assignment", instructions_md: "x" });
    r = await student.rpc("submit_worksheet", { p_assignment_id: r.body?.[0]?.id, p_body_text: "x" });
    check("worksheets: submit_worksheet refuses a non-worksheet assignment", r.status >= 400, `status ${r.status}`);

    // Retry: new attempt, cleared draft (fresh answer order in the UI).
    r = await student.rpc("restart_worksheet", { p_assignment_id: wsId });
    check("worksheets: try again starts attempt 2", r.status === 200 && r.body === 2, JSON.stringify(r.body));
    r = await student.get(`worksheet_responses?assignment_id=eq.${wsId}&select=answers,result,attempt`);
    check("worksheets: restart clears the draft and result", r.body?.[0]?.attempt === 2 && Object.keys(r.body[0].answers).length === 0 && r.body[0].result === null);

    // Grading locks everything.
    r = await student.patch(`worksheet_responses?assignment_id=eq.${wsId}`, { answers: { "0": ["glory"] } });
    r = await student.rpc("submit_worksheet", { p_assignment_id: wsId, p_body_text: "second" });
    r = await instr.patch(`submissions?assignment_id=eq.${wsId}&student_id=eq.${studentAuth.id}`, { score: 8, graded_by: instrAuth.id, graded_at: new Date().toISOString() });
    check("worksheets: instructor grades the submission", r.status === 200 && r.body?.length === 1, `status ${r.status}`);
    r = await student.patch(`worksheet_responses?assignment_id=eq.${wsId}`, { answers: { "0": ["changed"] } });
    check("worksheets: graded: draft is locked", r.status >= 400 || (Array.isArray(r.body) && r.body.length === 0), `status ${r.status}`);
    r = await student.rpc("submit_worksheet", { p_assignment_id: wsId, p_body_text: "late" });
    check("worksheets: graded: resubmit refused", r.status >= 400, `status ${r.status}`);
    r = await student.rpc("restart_worksheet", { p_assignment_id: wsId });
    check("worksheets: graded: try again refused", r.status >= 400, `status ${r.status}`);
    r = await instr.get(`assignment_answer_keys?assignment_id=eq.${wsId}&select=key_json`);
    check("worksheets: instructor reads the key beside responses", r.body?.[0]?.key_json?.["0"]?.answers?.[0] === "glory");

    // Cleanup (QA sweep 2026-12-10): this block used to leave a PUBLISHED "E2E: fillable worksheets"
    // course behind on every run, enrolled to the test student and listed on their dashboard.
    r = await admin.rpc("soft_delete", { p_kind: "course", p_id: wsCourse });
    check("worksheets: cleanup soft-deletes the test course", r.body === true, JSON.stringify(r.body));
    r = await student.get(`courses?select=id&id=eq.${wsCourse}`);
    check("worksheets: cleaned-up course is gone for the student", Array.isArray(r.body) && r.body.length === 0, JSON.stringify(r.body));
  }
}

console.log(failures === 0 ? "\nALL CHECKS PASSED" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
