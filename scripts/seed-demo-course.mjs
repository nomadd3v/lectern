// Seed rich demo content so the app can be explored fully: two seminary courses with real
// markdown lessons, a graded assignment, an auto-graded quiz (answers wired into the staff-only
// quiz_answers table), discussions, and a populated roster/gradebook. All people are synthetic.
//
// Runs as a superuser, so it bypasses RLS and can write quiz_answers and a pre-graded submission
// directly. Idempotent: it deletes any prior copy of these two courses (by title) before re-inserting.
// Needs the accounts from scripts/seed-test-users.mjs to exist first (demo/seed.sh runs both).
//
//   SEED_DB_URL=postgresql://supabase_admin:postgres@127.0.0.1:54422/postgres node scripts/seed-demo-course.mjs
// Local stack only. Set SEED_DB_URL to a LOCAL Postgres (the demo compose stack); SQL runs through psql.
// (A hosted project is reached through the Supabase management API instead: SUPABASE_PROJECT_REF +
// SUPABASE_ACCESS_TOKEN, kept for the maintainers' own environment.)
import { execFileSync } from "node:child_process";
import { isLocalUrl } from "./lib/seed-guard.mjs";

const PROJECT_REF = process.env.SUPABASE_PROJECT_REF;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const DB_URL = process.env.SEED_DB_URL;
if (DB_URL && !isLocalUrl(DB_URL.replace(/^postgres(ql)?:/, "http:"))) {
  console.error("Refusing to run: SEED_DB_URL must point at a local Postgres.");
  process.exit(1);
}
if (!DB_URL && !token) {
  console.error("Set SEED_DB_URL (local stack) or SUPABASE_ACCESS_TOKEN + SUPABASE_PROJECT_REF.");
  process.exit(1);
}

async function runSql(query) {
  if (DB_URL) {
    return execFileSync("psql", [DB_URL, "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1"], {
      input: query,
      encoding: "utf8",
    });
  }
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
  return body;
}

// One atomic DO block. Inner text literals use $md$…$md$ dollar-quoting so the
// markdown can contain apostrophes/quotes without SQL escaping.
const seed = `
do $do$
declare
  v_instr uuid;
  v_student uuid;
  v_course uuid;
  v_course2 uuid;
  v_l uuid;
  v_assign uuid;
  v_quiz uuid;
  v_q uuid;
  v_correct uuid;
  v_thread uuid;
begin
  select id into v_instr   from lectern.profiles where email = 'lms-instructor-test@example.test';
  select id into v_student from lectern.profiles where email = 'lms-student-test@example.test';
  if v_instr is null then raise exception 'instructor profile not found'; end if;

  -- Idempotency: remove prior seed of these courses (cascades to all children).
  delete from lectern.courses
   where title in (
     $md$BIB 101 · Foundations of Biblical Interpretation$md$,
     $md$THE 201 · The Doctrine of God$md$
   );

  -- ─────────────────────────────────────────────────────────────────────────
  -- COURSE 1 — Foundations of Biblical Interpretation (the flagship)
  -- ─────────────────────────────────────────────────────────────────────────
  insert into lectern.courses (title, description, status, instructor_id, sort_order)
  values (
    $md$BIB 101 · Foundations of Biblical Interpretation$md$,
    $md$An introduction to **hermeneutics** — the art and science of reading Scripture well. Over seven lessons we move from *why* interpretation matters to a practical, repeatable method for getting from the ancient text to faithful application today. Designed to run alongside our in-person Tuesday evening sessions at Example.$md$,
    'published', v_instr, 1
  ) returning id into v_course;

  -- Lesson 1 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$Welcome & How This Course Works$md$,
    $md$Getting Started$md$,
    $md$## Welcome to Example Seminary

I am glad you are here. Whether you have read the Bible for forty years or are opening it seriously for the first time, this course has one aim:

> To help you read the Bible for **what it actually says**, and then live in light of it.

### What you will be able to do by the end

- Explain why the "gap" between the ancient world and ours matters for reading.
- Move through a passage using a repeatable method: **observe → interpret → apply**.
- Read different *genres* (law, poetry, narrative, letter) on their own terms.
- Do a basic word study without falling into the common traps.

### How each week works

| When | What |
| --- | --- |
| Before class | Read the lesson here + any attached video |
| Tuesday, 7pm | We discuss it together, in person |
| After class | Post one question or insight in the discussion board |

There is a short **quiz** to check the core ideas and one **exegesis paper** near the end. Take your time — this is formation, not a race.

*Grace and peace,*
**Pastor Rivera**$md$,
    1
  ) returning id into v_l;
  insert into lectern.lesson_attachments (lesson_id, kind, title, url, sort_order)
  values (v_l, 'link', $md$Watch: "What is the Bible?" (BibleProject, 6 min)$md$,
          'https://www.youtube.com/watch?v=ak06MSETeo4', 1);
  insert into lectern.lesson_completions (lesson_id, student_id)
  select v_l, v_student where v_student is not null;

  -- Lesson 2 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$The Gap Between Then and Now$md$,
    $md$Part I — Why Interpretation Matters$md$,
    $md$## A word was written *to* someone, but not *to* us — first

Every sentence in the Bible was written in a language most of us do not speak, to a people who lived in a culture we have never visited, addressing situations we have never faced. That is the **gap**.

There are four gaps worth naming:

1. **Language** — Hebrew, Aramaic, and Greek.
2. **Culture** — honor and shame, patronage, temple, empire.
3. **Geography** — wilderness, sea, vineyard, city gate.
4. **Time** — thousands of years of history and covenant.

### Why this is good news, not bad news

It would be easy to feel discouraged. Instead, let this humble us and slow us down. The goal is not to make the Bible say what we already think — it is to **cross the gap** and hear what was actually said.

> "The distance between the text and the reader is real. Interpretation is the bridge."

Next lesson: what we are actually aiming at when we interpret.$md$,
    2
  );

  -- Lesson 3 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$The Goal: Authorial Intent$md$,
    $md$Part I — Why Interpretation Matters$md$,
    $md$## The meaning is the author's meaning

A text cannot mean just *anything*. The controlling question of all interpretation is:

> **What did the author intend to communicate to the original readers?**

That is the *meaning*. Everything else — how it strikes me, what it reminds me of — is *significance*, and significance must always be anchored to meaning.

### A quick test

Consider Jeremiah 29:11 — "For I know the plans I have for you…"

- **Meaning:** a promise to the exiles in Babylon that God would restore them after seventy years.
- **Significance for us:** God is faithful to His covenant people across generations — *but not* a guarantee that your business plan will succeed.

See the difference? We do not throw out application. We **ground** it.

### The method in one line

*Observe carefully → Interpret in context → Apply faithfully.* We spend the rest of the course on the middle step.$md$,
    3
  );

  -- Lesson 4 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$Context is King$md$,
    $md$Part II — The Interpreter's Toolkit$md$,
    $md$## The most important word in interpretation is *context*

Ninety percent of interpretive mistakes are context mistakes. There are two kinds:

### 1. Literary context (what surrounds the verse)

Never read a verse without reading the paragraph, and never the paragraph without the book's flow of thought. Ask:

- What comes immediately **before** and **after**?
- What is the author arguing across the whole chapter?

### 2. Historical context (the world behind the text)

- Who wrote it, to whom, and **why**?
- What situation prompted it?

> A text without a context is a pretext for a proof-text.

### Try it

Read Philippians 4:13 ("I can do all things through him who strengthens me"). Now read verses 11–12 right before it. What is Paul actually talking about? *Contentment in plenty and in want* — not athletic or financial triumph. Context changed the meaning entirely.$md$,
    4
  ) returning id into v_l;
  insert into lectern.lesson_attachments (lesson_id, kind, title, url, sort_order)
  values (v_l, 'link', $md$Reference: How to read a book of the Bible as a whole$md$,
          'https://bibleproject.com/explore/', 1);
  insert into lectern.lesson_completions (lesson_id, student_id)
  select v_l, v_student where v_student is not null;

  -- Lesson 5 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$Genre Matters$md$,
    $md$Part II — The Interpreter's Toolkit$md$,
    $md$## You already read genres differently

You do not read a poem the way you read a tax form, or a text from a friend the way you read a contract. Scripture contains many genres, and each has its own "rules of the road."

| Genre | Found in | Read it by… |
| --- | --- | --- |
| **Law** | Exodus–Deuteronomy | Asking what it revealed about God and covenant life |
| **Narrative** | Genesis, Kings, Acts | Watching the plot; description is not always prescription |
| **Poetry** | Psalms, Job | Feeling the imagery; don't flatten metaphor into prose |
| **Wisdom** | Proverbs | Taking proverbs as *general truths*, not iron promises |
| **Prophecy** | Isaiah, Amos | Hearing the covenant lawsuit before the far future |
| **Gospel** | Matthew–John | Following how each writer frames Jesus |
| **Epistle** | Romans–Jude | Tracing the argument, occasion, and audience |

### The classic mistake

Reading **narrative** as though everything a character does is a command. When David does something, the text is often *describing*, not *endorsing*. Ask what the narrator wants you to see.$md$,
    5
  );

  -- Lesson 6 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$Word Studies Without the Fallacies$md$,
    $md$Part II — The Interpreter's Toolkit$md$,
    $md$## Words are powerful — and easy to abuse

Word studies can open a passage up. They can also lead you badly astray. Here are the three traps to avoid.

### The root fallacy
Assuming a word's meaning is hidden in its origin. *Butterfly* is not a fly made of butter. **Usage determines meaning, not etymology.**

### The overload fallacy
Cramming every possible meaning of a word into one verse. A word means **one thing** in a given sentence — the context picks it.

### The English-concordance fallacy
Building a doctrine on an English word when the underlying Hebrew or Greek is several different words (or the same word translated many ways).

### A healthier method

1. Find how **the same author** uses the word elsewhere.
2. Let the **immediate context** narrow the range.
3. Only then reach for a lexicon — as a servant, not a master.

> Meaning is found in *sentences and paragraphs*, not in isolated words.$md$,
    6
  );

  -- Lesson 7 ─────────────────────────────────────────────────────────────────
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course,
    $md$The Bridge: From Meaning to Application$md$,
    $md$Part III — From Text to Life$md$,
    $md$## Crossing back over the gap

We started by naming the gap between then and now. Interpretation crosses *toward* the text. **Application crosses back** — carrying the author's meaning into our lives without distorting it.

### The bridge in four questions

1. **What did it mean then?** (the anchor — do not skip this)
2. **What is the timeless principle?** (the theology underneath the specifics)
3. **Where does that principle land today?** (our parallel situations)
4. **What, concretely, will I do?** (obedience, not just information)

### Worked example — Ephesians 4:29

- **Then:** Paul tells the Ephesian church to replace corrupting talk with words that build up.
- **Principle:** speech is for the good of others, according to their need.
- **Today:** group texts, staff meetings, the comment section, the dinner table.
- **Do:** this week, before I hit send, ask — *does this build up or tear down?*

### You now have a method

Observe → interpret in context → read the genre → weigh the words → **cross the bridge**. Take the quiz to check the core ideas, then bring your questions to Tuesday's session.$md$,
    7
  );

  -- Assignment ─────────────────────────────────────────────────────────────────
  insert into lectern.assignments (course_id, title, instructions_md, due_at, points_possible)
  values (v_course,
    $md$Exegesis Paper — Interpreting Philippians 2:1–11$md$,
    $md$## Your first exegesis paper

Write **800–1,200 words** interpreting **Philippians 2:1–11** (the great "Christ hymn"). Use the method from this course.

### Your paper should include

1. **Context** — What is going on in Philippi and in Paul's argument up to 2:1? (2–3 sentences.)
2. **Observation** — Trace the movement of the passage. Where does it descend? Where does it turn?
3. **Genre** — This is an epistle quoting what may be an early hymn. How does that shape your reading?
4. **Meaning** — In one sentence: what did Paul intend the Philippians to *do* because of who Christ is?
5. **Application** — One concrete, honest way this lands in your life this month.

### How you'll be graded

| Criterion | Points |
| --- | --- |
| Uses context (literary + historical) | 30 |
| Grounds application in authorial meaning | 30 |
| Reads the genre well | 20 |
| Clarity and structure | 20 |

Submit as text below, or upload a document. Bring a printed copy to class.$md$,
    now() + interval '14 days', 100
  ) returning id into v_assign;

  -- A pre-graded submission so the gradebook is alive
  if v_student is not null then
    insert into lectern.submissions
      (assignment_id, student_id, body_text, score, feedback, graded_by, graded_at)
    values (
      v_assign, v_student,
      $md$Paul writes from prison to a church he loves, and just before this passage (1:27–2:4) he is pleading for unity and humility. Into that plea he drops the hymn of 2:5–11… (full draft submitted in class). My application: I tend to insist on being right in staff meetings; this month I want to "count others more significant" by asking one genuine question before I argue.$md$,
      92,
      $md$Strong work — your context paragraph is exactly right, and I love that your application is specific and costly. To push you further: say one sentence on *why* the hymn moves from humiliation to exaltation, and how that shapes the call to humility. 92/100.$md$,
      v_instr, now() - interval '1 day'
    );
  end if;

  -- Quiz ───────────────────────────────────────────────────────────────────────
  insert into lectern.quizzes (course_id, title, description, attempt_limit)
  values (v_course,
    $md$Hermeneutics Fundamentals — Check Your Understanding$md$,
    $md$Five questions on the core ideas of the course. You have **two attempts**; your best score counts.$md$,
    2
  ) returning id into v_quiz;

  -- Q1
  insert into lectern.quiz_questions (quiz_id, prompt, kind, sort_order)
  values (v_quiz, $md$In interpretation, the "meaning" of a text is best defined as:$md$, 'multiple_choice', 1)
  returning id into v_q;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Whatever it brings to mind for me personally$md$, 1);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$What the original author intended to communicate to the original readers$md$, 2) returning id into v_correct;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Whatever my church tradition has always taught$md$, 3);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$The most spiritual-sounding option available$md$, 4);
  insert into lectern.quiz_answers (question_id, correct_option_id) values (v_q, v_correct);

  -- Q2
  insert into lectern.quiz_questions (quiz_id, prompt, kind, sort_order)
  values (v_quiz, $md$"A text without a context is a pretext for a proof-text." This warns primarily against ignoring:$md$, 'multiple_choice', 2)
  returning id into v_q;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Context$md$, 1) returning id into v_correct;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Punctuation$md$, 2);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Chapter numbers$md$, 3);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Cross-references$md$, 4);
  insert into lectern.quiz_answers (question_id, correct_option_id) values (v_q, v_correct);

  -- Q3 (true/false)
  insert into lectern.quiz_questions (quiz_id, prompt, kind, sort_order)
  values (v_quiz, $md$True or False: In biblical narrative, everything a character does is meant as a command for us to imitate.$md$, 'true_false', 3)
  returning id into v_q;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$True$md$, 1);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$False$md$, 2) returning id into v_correct;
  insert into lectern.quiz_answers (question_id, correct_option_id) values (v_q, v_correct);

  -- Q4
  insert into lectern.quiz_questions (quiz_id, prompt, kind, sort_order)
  values (v_quiz, $md$The "root fallacy" in word studies is the mistake of:$md$, 'multiple_choice', 4)
  returning id into v_q;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Determining a word's meaning from its etymology or origin instead of its usage$md$, 1) returning id into v_correct;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Reading too many verses at once$md$, 2);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Studying the historical background of a book$md$, 3);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Comparing several English translations$md$, 4);
  insert into lectern.quiz_answers (question_id, correct_option_id) values (v_q, v_correct);

  -- Q5
  insert into lectern.quiz_questions (quiz_id, prompt, kind, sort_order)
  values (v_quiz, $md$Which sequence best summarizes the interpretive method taught in this course?$md$, 'multiple_choice', 5)
  returning id into v_q;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Apply → observe → interpret$md$, 1);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Observe → interpret in context → apply faithfully$md$, 2) returning id into v_correct;
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Guess → defend → repeat$md$, 3);
  insert into lectern.quiz_options (question_id, label, sort_order) values (v_q, $md$Read the commentary, skip the text$md$, 4);
  insert into lectern.quiz_answers (question_id, correct_option_id) values (v_q, v_correct);

  -- Discussions ────────────────────────────────────────────────────────────────
  insert into lectern.discussion_threads (course_id, author_id, title, body_md, pinned)
  values (v_course, v_instr,
    $md$Start here — introduce yourself$md$,
    $md$Welcome, everyone! In a reply below, tell us: **your name, one thing you hope to get out of this course, and the hardest passage of Scripture you have ever tried to understand.** I will go first in the comments.$md$,
    true
  ) returning id into v_thread;
  insert into lectern.discussion_replies (thread_id, author_id, body_md)
  values (v_thread, v_instr,
    $md$I'm the instructor. I hope to give you a method you actually use for the rest of your life. My hardest passage: Romans 9 — I still bring my questions to it every year.$md$);
  if v_student is not null then
    insert into lectern.discussion_replies (thread_id, author_id, body_md)
    values (v_thread, v_student,
      $md$Hi all — excited to be here. The hardest passage for me has always been the end of Job. Looking forward to learning a real method instead of just guessing!$md$);
  end if;

  insert into lectern.discussion_threads (course_id, author_id, title, body_md, pinned)
  values (v_course, v_instr,
    $md$Lesson 4 discussion: find a verse that changes with context$md$,
    $md$We saw how Philippians 4:13 shifts once you read verses 11–12. **Post one other verse you have heard used out of context** — and then tell us what it means once you read the surrounding paragraph.$md$,
    false
  );

  -- Enroll the demo student
  if v_student is not null then
    insert into lectern.enrollments (course_id, student_id, status, enrolled_by)
    values (v_course, v_student, 'active', v_instr)
    on conflict (course_id, student_id) do nothing;
  end if;

  -- ─────────────────────────────────────────────────────────────────────────
  -- COURSE 2 — The Doctrine of God (compact, for list variety)
  -- ─────────────────────────────────────────────────────────────────────────
  insert into lectern.courses (title, description, status, instructor_id, sort_order)
  values (
    $md$THE 201 · The Doctrine of God$md$,
    $md$A survey of *theology proper* — who God is in His character and triune life. Builds on BIB 101; taught in the winter term.$md$,
    'published', v_instr, 2
  ) returning id into v_course2;

  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course2,
    $md$The Attributes of God$md$, $md$Unit 1 — Who God Is$md$,
    $md$## Knowing God by His attributes

Theologians often sort God's attributes into two families:

- **Incommunicable** — those God does *not* share with us: *aseity* (self-existence), immutability, eternality, omnipresence.
- **Communicable** — those we reflect in part: love, justice, mercy, faithfulness, wisdom.

> "What comes into our minds when we think about God is the most important thing about us." — A. W. Tozer

We will take one attribute per week and ask: what does this mean, and how should it change the way I pray?$md$,
    1
  );
  insert into lectern.lessons (course_id, title, section_title, content_md, sort_order)
  values (v_course2,
    $md$The Trinity: One God, Three Persons$md$, $md$Unit 1 — Who God Is$md$,
    $md$## The grammar of the Trinity

The church has confessed a careful set of statements:

1. God is **one** in essence (Deuteronomy 6:4).
2. The Father, the Son, and the Spirit are each fully **God**.
3. The Father, the Son, and the Spirit are **distinct** persons.

Hold all three and you are on the ancient road. Drop any one and you fall into a classic error — modalism, tritheism, or subordinationism.

*This is not a puzzle to solve but a God to worship.*$md$,
    2
  );

  if v_student is not null then
    insert into lectern.enrollments (course_id, student_id, status, enrolled_by)
    values (v_course2, v_student, 'active', v_instr)
    on conflict (course_id, student_id) do nothing;
  end if;


end
$do$;
`;

console.log("Seeding demo courses…");
await runSql(seed);

const summary = await runSql(`
  select
    (select count(*) from lectern.courses where instructor_id =
        (select id from lectern.profiles where email='lms-instructor-test@example.test')) as courses_owned,
    (select count(*) from lectern.lessons l join lectern.courses c on c.id=l.course_id
        where c.title like 'BIB 101%') as bib101_lessons,
    (select count(*) from lectern.quiz_questions qq join lectern.quizzes q on q.id=qq.quiz_id
        join lectern.courses c on c.id=q.course_id where c.title like 'BIB 101%') as quiz_questions,
    (select count(*) from lectern.quiz_answers qa join lectern.quiz_questions qq on qq.id=qa.question_id
        join lectern.quizzes q on q.id=qq.quiz_id join lectern.courses c on c.id=q.course_id
        where c.title like 'BIB 101%') as answers_wired,
    (select count(*) from lectern.discussion_threads t join lectern.courses c on c.id=t.course_id
        where c.title like 'BIB 101%') as threads;
`);
console.log("Done:", typeof summary === "string" ? summary.trim() : JSON.stringify(summary[0] ?? summary));
