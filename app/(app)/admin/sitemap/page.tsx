import Link from "next/link";
// Aliased: the bare `Map` icon would shadow the global Map constructor below.
import {
  Code2,
  ExternalLink,
  Eye,
  Map as MapIcon,
  MousePointerClick,
  Pencil,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Site map" };

/**
 * Admin walkthrough index (the client, 2026-08-07): every page in the app in one
 * place so content can be proof-read without hunting through nav.
 *
 * The route list below is HAND-MAINTAINED — the App Router's file tree can't be
 * walked at runtime (it isn't in the serverless bundle). When you add a page
 * under app/(app)/, add a row here. Dynamic segments ([courseId], [lessonId]…)
 * are filled from live rows at request time.
 *
 * `edit` marks how the words on the page get changed:
 *   "live" — managed content (ADR-016): click the copy on the page and edit it.
 *   "app"  — authored in the LMS (lessons, resources, announcements…).
 *   "code" — labels and layout that ship in the code, or a page whose job is
 *            actions rather than wording; needs a change request to the owner.
 */
type Edit = "app" | "live" | "code";

type Row = {
  href: string;
  label: string;
  note?: string;
  edit: Edit;
  /** Student-facing surface: staff should flip view-as-student to see it right. */
  student?: boolean;
  /**
   * Variants of the same page reached by a URL parameter — e.g. the ADR-019
   * admin preview states of /apply. Listed as indented children so nobody has
   * to know the parameter exists, let alone hand-edit the address bar.
   */
  children?: Row[];
};

const SITE_WIDE: Row[] = [
  { href: "/dashboard", label: "Dashboard", edit: "live", note: "Announcements feed + course cards" },
  { href: "/courses", label: "Courses index", edit: "live" },
  { href: "/about", label: "About the seminary", edit: "live" },
  { href: "/grades", label: "My grades", edit: "live", student: true },
  { href: "/transcripts", label: "Transcripts", edit: "live" },
  { href: "/certificates", label: "Certificates", edit: "live" },
  {
    href: "/billing",
    label: "Tuition & billing",
    edit: "live",
    note: "Tier and installment tuition (PayArc)",
  },
  { href: "/account", label: "Account settings", edit: "live" },
];

const ADMIN: Row[] = [
  {
    href: "/admin/users",
    label: "Users — approve, roles, revoke",
    edit: "code",
    note: "Account actions, not wording",
  },
  {
    href: "/admin/applications",
    label: "Applications — review who applied",
    edit: "code",
    note: "Application actions, not wording",
  },
  { href: "/admin/announcements", label: "Seminary announcements", edit: "app" },
  {
    href: "/admin/enrollments",
    label: "Enrollments",
    edit: "code",
    note: "Enrollment actions, not wording",
  },
  { href: "/admin/cohorts", label: "Terms", edit: "app" },
  { href: "/admin/grade-scale", label: "Grading scale", edit: "app" },
  { href: "/admin/analytics", label: "Analytics", edit: "code" },
  {
    href: "/admin/pages",
    label: "Managed pages",
    edit: "code",
    note: "Version history for the click-to-edit pages",
  },
  { href: "/admin/sitemap", label: "Site map (this page)", edit: "code" },
  { href: "/courses/new", label: "Create a course", edit: "app" },
];

const SIGNED_OUT: Row[] = [
  {
    href: "/apply",
    label: "Apply to the seminary (public)",
    edit: "live",
    note: "What a prospective student lands on",
    // Admin preview (ADR-019). Signed in, /apply shows "you're already a
    // member" — these open the branches a visitor actually gets.
    children: [
      { href: "/apply?preview=entry", label: "First visit — enter your email", edit: "live" },
      { href: "/apply?preview=sent", label: "After the link is sent", edit: "live" },
      {
        href: "/apply?preview=form",
        label: "The application itself",
        edit: "code",
        note: "Every question, agreement and upload",
      },
      { href: "/apply?preview=submitted", label: "After submitting", edit: "code" },
      { href: "/apply?preview=accepted", label: "Accepted", edit: "code" },
      { href: "/apply?preview=rejected", label: "Not accepted", edit: "code" },
    ],
  },
  { href: "/login", label: "Sign in", edit: "live" },
  { href: "/signup", label: "Create an account", edit: "live" },
  { href: "/forgot-password", label: "Forgot password", edit: "code" },
  { href: "/reset-password", label: "Set a new password", edit: "code", note: "Normally reached from the emailed link" },
  {
    href: "/pending",
    label: "Awaiting approval",
    edit: "live",
    note: "All three states shown at once in edit mode",
  },
];

/** Per-course routes. `{p}` placeholders are substituted per course. */
const COURSE_STUDENT: Row[] = [
  { href: "/courses/{course}", label: "Course home", edit: "app", student: true },
  { href: "/courses/{course}/lessons/{lesson}", label: "A lesson", edit: "app", student: true },
  { href: "/courses/{course}/resources", label: "Resources / textbooks", edit: "app", student: true },
  { href: "/courses/{course}/assignments", label: "Assignments list", edit: "app", student: true },
  { href: "/courses/{course}/assignments/{assignment}", label: "An assignment", edit: "app", student: true },
  { href: "/courses/{course}/quizzes", label: "Quizzes list", edit: "app", student: true },
  { href: "/courses/{course}/quizzes/{quiz}", label: "Taking a quiz", edit: "app", student: true },
  { href: "/courses/{course}/discussions", label: "Discussion board", edit: "app", student: true },
  { href: "/courses/{course}/discussions/{thread}", label: "A discussion thread", edit: "app", student: true },
  { href: "/courses/{course}/discussions/new", label: "Start a discussion", edit: "code", student: true },
  { href: "/courses/{course}/grades", label: "Grades in this course", edit: "code", student: true },
];

const COURSE_MANAGE: Row[] = [
  { href: "/courses/{course}/manage", label: "Course builder (staff home)", edit: "app" },
  { href: "/courses/{course}/manage/settings", label: "Settings — title, description, term", edit: "app" },
  { href: "/courses/{course}/manage/lessons", label: "Lessons", edit: "app" },
  { href: "/courses/{course}/manage/lessons/{lesson}", label: "Edit a lesson", edit: "app" },
  { href: "/courses/{course}/manage/resources", label: "Resources", edit: "app" },
  { href: "/courses/{course}/manage/assignments", label: "Assignments", edit: "app" },
  { href: "/courses/{course}/manage/assignments/new", label: "New assignment", edit: "app" },
  { href: "/courses/{course}/manage/assignments/{assignment}", label: "Edit / grade an assignment", edit: "app" },
  { href: "/courses/{course}/manage/quizzes", label: "Quizzes", edit: "app" },
  { href: "/courses/{course}/manage/quizzes/new", label: "New quiz", edit: "app" },
  { href: "/courses/{course}/manage/quizzes/{quiz}", label: "Edit a quiz", edit: "app" },
  { href: "/courses/{course}/manage/import", label: "Import / AI ingestion", edit: "app" },
  { href: "/courses/{course}/manage/announcements", label: "Course announcements", edit: "app" },
  {
    href: "/courses/{course}/manage/roster",
    label: "Roster & completion",
    // Not content editing — this is where staff stamp a student as complete.
    edit: "code",
    note: "Enrollment actions, not wording",
  },
  { href: "/courses/{course}/manage/gradebook", label: "Gradebook", edit: "code" },
  {
    href: "/courses/{course}/manage/categories",
    label: "Weighting (grade categories)",
    edit: "app",
  },
];

function EditBadge({ edit }: { edit: Edit }): React.ReactElement {
  if (edit === "live") {
    return (
      <Badge variant="default" className="shrink-0 gap-1">
        <MousePointerClick className="h-3 w-3" />
        Edit on the page
      </Badge>
    );
  }
  if (edit === "app") {
    return (
      <Badge variant="success" className="shrink-0 gap-1">
        <Pencil className="h-3 w-3" />
        Edit in app
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="shrink-0 gap-1">
      <Code2 className="h-3 w-3" />
      Ask the team
    </Badge>
  );
}

function RowLink({ row }: { row: Row }): React.ReactElement {
  const missing = row.href.includes("{");
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/60 py-2 last:border-0">
      {missing ? (
        <span className="text-sm text-muted-foreground">{row.label}</span>
      ) : (
        <Link
          href={row.href}
          className="text-sm font-medium hover:underline"
          target="_blank"
        >
          {row.label}
          <ExternalLink className="ml-1 inline h-3 w-3 align-[-1px] opacity-60" />
        </Link>
      )}
      {row.student && (
        <Eye className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-label="Student-facing page" />
      )}
      <span className="text-xs text-muted-foreground">
        {missing ? "no example content yet" : row.note}
      </span>
      <span className="ml-auto">
        <EditBadge edit={row.edit} />
      </span>
    </li>
  );
}

function RowList({ rows }: { rows: Row[] }): React.ReactElement {
  return (
    <ul className="flex flex-col">
      {rows.map((r) => (
        <li key={r.href + r.label}>
          <ul className="flex flex-col">
            <RowLink row={r} />
          </ul>
          {r.children && r.children.length > 0 && (
            <ul className="flex flex-col border-l-2 border-border pl-4">
              {r.children.map((child) => (
                <RowLink key={child.href + child.label} row={child} />
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

/** First live id per course, for filling a `[lessonId]`-style segment. */
function firstByCourse(
  rows: { id: string; course_id: string }[] | null
): Map<string, string> {
  const out = new Map<string, string>();
  for (const r of rows ?? []) if (!out.has(r.course_id)) out.set(r.course_id, r.id);
  return out;
}

export default async function SitemapPage(): Promise<React.ReactElement> {
  await requireAdmin();
  const supabase = await createClient();

  const [
    { data: courses },
    { data: lessons },
    { data: assignments },
    { data: quizzes },
    { data: threads },
    { data: completed },
    { data: students },
  ] = await Promise.all([
    supabase
      .from("courses")
      .select("id, title, status")
      .is("deleted_at", null)
      .order("sort_order")
      .order("title"),
    supabase
      .from("lessons")
      .select("id, course_id")
      .is("deleted_at", null)
      .order("sort_order"),
    supabase
      .from("assignments")
      .select("id, course_id")
      .is("deleted_at", null)
      .order("created_at"),
    supabase
      .from("quizzes")
      .select("id, course_id")
      .is("deleted_at", null)
      .order("created_at"),
    supabase
      .from("discussion_threads")
      .select("id, course_id")
      .is("deleted_at", null)
      .order("created_at"),
    supabase
      .from("enrollments")
      .select("id")
      .not("completed_at", "is", null)
      .limit(1),
    supabase
      .from("profiles")
      .select("id, full_name")
      .eq("role", "student")
      .eq("status", "approved")
      .order("full_name")
      .limit(1),
  ]);

  const lessonOf = firstByCourse(lessons);
  const assignmentOf = firstByCourse(assignments);
  const quizOf = firstByCourse(quizzes);
  const threadOf = firstByCourse(threads);

  const fill = (rows: Row[], courseId: string): Row[] =>
    rows.map((r) => ({
      ...r,
      href: r.href
        .replace("{course}", courseId)
        .replace("{lesson}", lessonOf.get(courseId) ?? "{lesson}")
        .replace("{assignment}", assignmentOf.get(courseId) ?? "{assignment}")
        .replace("{quiz}", quizOf.get(courseId) ?? "{quiz}")
        .replace("{thread}", threadOf.get(courseId) ?? "{thread}"),
    }));

  const certificate = completed?.[0]?.id;
  const student = students?.[0];

  const records: Row[] = [
    {
      href: certificate ? `/certificates/${certificate}` : "/certificates/{enrollment}",
      label: "A printed certificate",
      note: "Rendered from a completed enrollment",
      edit: "code",
    },
    {
      href: student ? `/transcripts/${student.id}` : "/transcripts/{student}",
      label: student ? `A student transcript — ${student.full_name}` : "A student transcript",
      edit: "code",
    },
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        kicker="Admin"
        title={
          <span className="flex items-center gap-2">
            <MapIcon className="h-6 w-6 text-primary-ink" aria-hidden />
            Site map
          </span>
        }
        lede="Every page in the LMS, with a real example behind each link so you can read the site end to end. Links open in a new tab."
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-base">How to read this</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
          <p className="flex items-center gap-2">
            <EditBadge edit="live" />
            Click the words on the page and rewrite them. Every change is
            versioned — history lives under{" "}
            <Link href="/admin/pages" className="underline">
              Pages
            </Link>
            .
          </p>
          <p className="flex items-center gap-2">
            <EditBadge edit="app" />
            Content you author in the LMS — lessons, resources, quizzes,
            announcements — under the course&rsquo;s manage tabs.
          </p>
          <p className="flex items-center gap-2">
            <EditBadge edit="code" />
            Labels and layout that ship in the code, or a page whose job is
            actions rather than wording. Use{" "}
            <strong>Send feedback</strong> on the floating help button
            (bottom-right) — it goes straight to the team.
          </p>
          <p className="flex items-center gap-2">
            <Eye className="h-4 w-4 shrink-0 text-amber-600" />
            Student-facing page. As an admin you see the staff version by
            default — turn on <strong>View as student</strong> from a course
            page to check what a student actually sees.
          </p>
          <p>
            Rows marked <em>no example content yet</em> have no live record to
            open — e.g. no assignment has been created in that course, so
            there&rsquo;s no assignment page to look at. Add one and the link
            appears.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Everyone</CardTitle>
          <CardDescription>Pages any approved member can reach.</CardDescription>
        </CardHeader>
        <CardContent>
          <RowList rows={SITE_WIDE} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Admin</CardTitle>
          <CardDescription>Visible only to admins.</CardDescription>
        </CardHeader>
        <CardContent>
          <RowList rows={ADMIN} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Courses ({(courses ?? []).length})</CardTitle>
          <CardDescription>
            Open a course to see its student pages and its staff pages. Draft
            courses are invisible to students until published.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {(courses ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">
              No courses yet — create one from{" "}
              <Link href="/courses/new" className="underline">
                Create a course
              </Link>
              .
            </p>
          )}
          {(courses ?? []).map((c) => (
            <details key={c.id} className="rounded-md border border-border px-4 py-3">
              <summary className="flex cursor-pointer items-center gap-3 text-sm font-medium">
                {c.title}
                <Badge variant={c.status === "published" ? "success" : "warning"}>
                  {c.status}
                </Badge>
              </summary>
              <div className="mt-3 grid grid-cols-1 gap-6 md:grid-cols-2">
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    What students see
                  </h3>
                  <RowList rows={fill(COURSE_STUDENT, c.id)} />
                </div>
                <div>
                  <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Staff pages
                  </h3>
                  <RowList rows={fill(COURSE_MANAGE, c.id)} />
                </div>
              </div>
            </details>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Individual records</CardTitle>
          <CardDescription>
            Pages generated per person — one live example each.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RowList rows={records} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signed-out pages</CardTitle>
          <CardDescription>
            What a visitor or a brand-new student sees. These render fine while
            you are signed in, so you can read the wording straight from here —
            just don&rsquo;t fill the forms in.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RowList rows={SIGNED_OUT} />
        </CardContent>
      </Card>
    </div>
  );
}
