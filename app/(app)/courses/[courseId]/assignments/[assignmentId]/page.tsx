// Page for `/courses/[courseId]/assignments/[assignmentId]`.
import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Markdown } from "@/components/markdown";
import { PrintButton } from "@/components/print-button";
import { SubmissionForm } from "@/components/submission-form";
import { WorksheetFill } from "@/components/worksheet/worksheet-fill";
import { asForm, type Answers, type CheckResult } from "@/lib/curriculum/worksheet-form";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Assignment" };

export default async function AssignmentPage({
  params,
}: {
  params: Promise<{ courseId: string; assignmentId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, assignmentId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [{ data: assignment }, { data: submission }, { data: enrollment }] = await Promise.all([
    supabase
      .from("assignments")
      .select("*")
      .eq("id", assignmentId)
      .eq("course_id", courseId)
      .maybeSingle(),
    supabase
      .from("submissions")
      .select("*")
      .eq("assignment_id", assignmentId)
      .eq("student_id", profile.id)
      .maybeSingle(),
    supabase
      .from("enrollments")
      .select("start_on, completed_at")
      .eq("course_id", courseId)
      .eq("student_id", profile.id)
      .eq("status", "active")
      .maybeSingle(),
  ]);
  if (!assignment) notFound();
  const form = asForm(assignment.worksheet_form);
  const { data: draft } = form
    ? await supabase
        .from("worksheet_responses")
        .select("answers, attempt, result, submitted_at, updated_at")
        .eq("assignment_id", assignmentId)
        .eq("student_id", profile.id)
        .maybeSingle()
    : { data: null };
  // Rolling starts (ADR-021): due dates are advisory for a paced student.
  const paced = Boolean(enrollment?.start_on) && !enrollment?.completed_at;

  const staff = isStaff(profile) && !(await viewingAsStudent());
  const graded = submission?.score != null;
  let submissionFileUrl: string | null = null;
  if (submission?.file_path) {
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(submission.file_path, 3600);
    submissionFileUrl = data?.signedUrl ?? null;
  }

  const now = new Date().getTime();
  const dueMs = assignment.due_at ? new Date(assignment.due_at).getTime() : null;
  const overdue = dueMs !== null && dueMs < now && !submission && !paced;
  const daysLeft = dueMs !== null ? Math.ceil((dueMs - now) / 86_400_000) : null;
  const state = graded
    ? { label: "Graded", variant: "success" as const }
    : submission
      ? { label: "Submitted", variant: "info" as const }
      : overdue
        ? { label: "Overdue", variant: "destructive" as const }
        : { label: "Not submitted", variant: "warning" as const };

  const facts: { label: string; value: React.ReactNode; tone?: string }[] = [
    {
      label: "Due",
      value: assignment.due_at ? formatDateTime(assignment.due_at) : "No due date",
    },
    ...(daysLeft !== null && !graded && !(paced && daysLeft < 0)
      ? [
          {
            label: daysLeft >= 0 ? "Time left" : "Late by",
            value:
              daysLeft === 0
                ? "Today"
                : `${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"}`,
            tone: daysLeft <= 2 ? "text-warning-ink" : undefined,
          },
        ]
      : []),
    { label: "Points", value: assignment.points_possible },
    ...(!staff ? [{ label: "Status", value: <Badge variant={state.variant}>{state.label}</Badge> }] : []),
  ];

  return (
    <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1.5">
            <Link
              href={`/courses/${courseId}/assignments`}
              className="focus-ring eyebrow w-fit rounded-sm hover:underline print:hidden"
            >
              Assignment
            </Link>
            <h2 className="font-display text-[26px] font-black leading-tight tracking-[-0.012em]">
              {assignment.title}
            </h2>
          </div>
          {assignment.instructions_md.trim() && !form && (
            <div className="print:hidden">
              <PrintButton />
            </div>
          )}
        </div>

        {form && !staff ? (
          <WorksheetFill
            title={assignment.title}
            form={form}
            courseId={courseId}
            assignmentId={assignmentId}
            studentId={profile.id}
            studentName={profile.full_name}
            initialAnswers={(draft?.answers ?? {}) as Answers}
            initialAttempt={draft?.attempt ?? 1}
            initialSavedAt={draft?.updated_at ?? null}
            initialResult={(draft?.result ?? null) as CheckResult | null}
            submittedAt={draft?.submitted_at ?? null}
            graded={graded}
          />
        ) : null}

        <Card className={form && !staff ? "hidden" : undefined}>
          <CardHeader>
            <CardTitle>Instructions</CardTitle>
          </CardHeader>
          <CardContent className="text-[15.5px] leading-relaxed text-foreground-soft">
            {assignment.instructions_md.trim() ? (
              <Markdown>{assignment.instructions_md}</Markdown>
            ) : (
              <p className="text-muted-foreground">
                No written instructions — see your instructor&apos;s notes in class.
              </p>
            )}
          </CardContent>
        </Card>

        {staff ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl print:hidden border border-border bg-card px-5 py-4 text-sm text-muted-foreground shadow-card">
            <span>You&apos;re viewing as staff.</span>
            <Link
              href={`/courses/${courseId}/manage/assignments/${assignmentId}`}
              className="focus-ring rounded-sm font-semibold text-primary-ink underline underline-offset-4"
            >
              Grade submissions →
            </Link>
          </div>
        ) : form ? null : (
          <Card className="print:hidden">
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <CardTitle>
                  {graded
                    ? "Your submission"
                    : submission
                      ? "Your submission"
                      : "Submit your work"}
                </CardTitle>
                <CardDescription>
                  {graded
                    ? "Locked — this has been graded."
                    : submission
                      ? `Last submitted ${formatDateTime(submission.submitted_at)}. You can resubmit until it is graded.`
                      : "Nothing submitted yet. You can resubmit until it is graded."}
                </CardDescription>
              </div>
              <Badge variant={state.variant} className="shrink-0">
                {state.label}
              </Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {submissionFileUrl && (
                <a
                  href={submissionFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="focus-ring flex w-fit items-center gap-2 rounded-[10px] border border-border-strong bg-card px-3 py-2 text-sm font-medium hover:bg-muted"
                >
                  <Download className="h-4 w-4 text-primary-ink" />
                  Attached file
                </a>
              )}
              {graded ? (
                submission?.body_text && (
                  <div className="whitespace-pre-wrap rounded-xl bg-muted p-4 text-sm">
                    {submission.body_text}
                  </div>
                )
              ) : (
                <SubmissionForm
                  courseId={courseId}
                  assignmentId={assignmentId}
                  studentId={profile.id}
                  defaultText={submission?.body_text ?? ""}
                  hasExisting={Boolean(submission)}
                />
              )}
            </CardContent>
          </Card>
        )}
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-6 print:hidden">
        <Card>
          <dl className="flex flex-col gap-3 px-5 py-4 text-sm">
            {facts.map((f) => (
              <div key={f.label} className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className={"text-right font-bold " + (f.tone ?? "")}>{f.value}</dd>
              </div>
            ))}
          </dl>
        </Card>
        {!staff &&
          (graded ? (
            <div className="rounded-[14px] border border-success-ink/20 bg-success-soft px-5 py-4 text-success-ink">
              <p className="text-[11.5px] font-bold uppercase tracking-[0.1em]">Grade</p>
              <p className="mt-1 font-display text-[28px] font-black leading-none">
                {submission?.score}
                <span className="text-base font-bold opacity-70">
                  {" "}/ {assignment.points_possible}
                </span>
              </p>
              {submission?.feedback && (
                <p className="mt-3 whitespace-pre-wrap text-sm text-foreground-soft">
                  {submission.feedback}
                </p>
              )}
            </div>
          ) : (
            <div className="rounded-[14px] border border-success-ink/20 bg-success-soft px-5 py-4 text-sm text-success-ink">
              <p className="text-[11.5px] font-bold uppercase tracking-[0.1em]">
                When graded
              </p>
              <p className="mt-1">
                Your score and your instructor&apos;s feedback appear here and in
                Grades. Submissions lock once graded.
              </p>
            </div>
          ))}
      </aside>
    </div>
  );
}
