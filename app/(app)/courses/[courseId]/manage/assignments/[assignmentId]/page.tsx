// Page for `/courses/[courseId]/manage/assignments/[assignmentId]`.
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { DueDatePicker } from "@/components/due-date-picker";
import { LessonEditorDynamic } from "@/components/editor/lesson-editor-dynamic";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/confirm-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Markdown } from "@/components/markdown";
import { PrintButton } from "@/components/print-button";
import { Textarea } from "@/components/ui/textarea";
import { ResponseReview } from "@/components/worksheet/response-review";
import { asForm, type Answers, type CheckResult, type WorksheetKey } from "@/lib/curriculum/worksheet-form";
import {
  deleteAssignment,
  gradeSubmission,
  updateAssignment,
} from "@/lib/actions/assignments";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { formatDateTime } from "@/lib/utils";

export const metadata = { title: "Grade assignment" };

function toLocalInputValue(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default async function GradeAssignmentPage({
  params,
}: {
  params: Promise<{ courseId: string; assignmentId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, assignmentId } = await params;
  const { course } = await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const [{ data: assignment }, { data: allSubmissions }, { data: roster }, { data: cohort }, { data: answerKey }, { data: responses }] =
    await Promise.all([
      supabase
        .from("assignments")
        .select("*")
        .eq("id", assignmentId)
        .eq("course_id", courseId)
        .maybeSingle(),
      supabase
        .from("submissions")
        .select("*, profiles!submissions_student_id_fkey(full_name, email)")
        .eq("assignment_id", assignmentId)
        .order("submitted_at"),
      supabase
        .from("enrollments")
        .select("student_id")
        .eq("course_id", courseId)
        .eq("status", "active"),
      course.cohort_id
        ? supabase.from("cohorts").select("ends_on").eq("id", course.cohort_id).maybeSingle()
        : Promise.resolve({ data: null }),
      // Staff-only worksheet key (migration 057; RLS gives students no read path).
      supabase
        .from("assignment_answer_keys")
        .select("answer_key_md, key_json")
        .eq("assignment_id", assignmentId)
        .maybeSingle(),
      // Fillable-worksheet responses (migration 058): instructors read drafts and submitted work.
      supabase
        .from("worksheet_responses")
        .select("student_id, answers, result, attempt, submitted_at, updated_at")
        .eq("assignment_id", assignmentId),
    ]);
  if (!assignment) notFound();
  const form = asForm(assignment.worksheet_form);
  const responseByStudent = new Map((responses ?? []).map((r) => [r.student_id, r]));
  const keyJson = (answerKey?.key_json ?? null) as WorksheetKey | null;
  const termEndsOn = cohort?.ends_on ?? null;

  // Only actively enrolled students count — staff self-tests (ADR-004) and
  // dropped students' work would otherwise inflate the list vs the gradebook.
  const activeIds = new Set((roster ?? []).map((r) => r.student_id));
  const drafts = (responses ?? []).filter((r) => !r.submitted_at && activeIds.has(r.student_id));
  const { data: draftProfiles } = drafts.length
    ? await supabase.from("profiles").select("id, full_name").in("id", drafts.map((d) => d.student_id))
    : { data: [] as { id: string; full_name: string }[] };
  const nameById = new Map((draftProfiles ?? []).map((p) => [p.id, p.full_name]));
  const submissions = (allSubmissions ?? []).filter((s) =>
    activeIds.has(s.student_id)
  );
  const otherSubs = (allSubmissions ?? []).filter(
    (s) => !activeIds.has(s.student_id)
  );

  const fileUrls = new Map<string, string>();
  for (const sub of submissions ?? []) {
    if (!sub.file_path) continue;
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(sub.file_path, 3600);
    if (data) fileUrls.set(sub.id, data.signedUrl);
  }

  return (
    <div className="flex flex-col gap-6">
      {answerKey?.answer_key_md && (
        <Card>
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <CardTitle>Answer key</CardTitle>
              <CardDescription>
                Staff only. Students cannot see this.
              </CardDescription>
            </div>
            <div className="print:hidden">
              <PrintButton />
            </div>
          </CardHeader>
          <CardContent className="text-[15px] leading-relaxed">
            <Markdown>{answerKey.answer_key_md}</Markdown>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader>
          <CardTitle>Submissions ({(submissions ?? []).length})</CardTitle>
          <CardDescription>
            Grading locks the student&apos;s submission.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {(submissions ?? []).length === 0 && (
            <p className="text-sm text-muted-foreground">No submissions yet.</p>
          )}
          {(submissions ?? []).map((sub) => (
            <div
              key={sub.id}
              className="rounded-lg border border-border p-4"
            >
              <div className="flex items-center justify-between">
                <p className="font-medium">
                  {sub.profiles?.full_name}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    · {formatDateTime(sub.submitted_at)}
                  </span>
                </p>
                {sub.score != null ? (
                  <Badge variant="success">
                    {sub.score}/{assignment.points_possible}
                  </Badge>
                ) : (
                  <Badge variant="warning">ungraded</Badge>
                )}
              </div>
              {form && responseByStudent.get(sub.student_id)?.submitted_at ? (
                <ResponseReview
                  form={form}
                  keyJson={keyJson}
                  answers={responseByStudent.get(sub.student_id)!.answers as Answers}
                  result={(responseByStudent.get(sub.student_id)!.result ?? null) as CheckResult | null}
                />
              ) : sub.body_text && (
                <div className="mt-3 rounded-md bg-muted p-3 text-sm whitespace-pre-wrap">
                  {sub.body_text}
                </div>
              )}
              {fileUrls.has(sub.id) && (
                <a
                  href={fileUrls.get(sub.id)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 flex w-fit items-center gap-2 rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
                >
                  <Download className="h-4 w-4 text-primary" /> Attached file
                </a>
              )}
              <div className="mt-4 border-t border-border pt-4">
                <AuthForm
                  action={gradeSubmission}
                  submitLabel={sub.score != null ? "Update grade" : "Save grade"}
                >
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="submissionId" value={sub.id} />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-[8rem_1fr]">
                    <div className="flex flex-col gap-1.5">
                      <Label>Score / {assignment.points_possible}</Label>
                      <Input
                        name="score"
                        type="number"
                        min={0}
                        max={assignment.points_possible}
                        step="0.5"
                        defaultValue={sub.score ?? ""}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label>Feedback</Label>
                      <Textarea
                        name="feedback"
                        rows={2}
                        defaultValue={sub.feedback ?? ""}
                      />
                    </div>
                  </div>
                </AuthForm>
              </div>
            </div>
          ))}
          {form && drafts.length > 0 && (
            <div className="border-t border-border pt-3">
              <p className="text-sm font-semibold">Drafts in progress ({drafts.length})</p>
              {drafts.map((d) => (
                <details key={d.student_id} className="mt-2 rounded-lg border border-border px-3 py-2">
                  <summary className="cursor-pointer text-sm">
                    {nameById.get(d.student_id) ?? "Student"}{" "}
                    <span className="text-muted-foreground">
                      · attempt {d.attempt} · last edit {formatDateTime(d.updated_at)}
                    </span>
                  </summary>
                  <ResponseReview form={form} keyJson={keyJson} answers={d.answers as Answers} result={null} />
                </details>
              ))}
            </div>
          )}
          {otherSubs.length > 0 && (
            <p className="border-t border-border pt-3 text-xs text-muted-foreground">
              Not shown ({otherSubs.length}):{" "}
              {otherSubs
                .map((s) => s.profiles?.full_name ?? "Unknown")
                .join(", ")}{" "}
              — staff self-tests or dropped students; these never appear in the
              gradebook.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assignment settings</CardTitle>
        </CardHeader>
        <CardContent>
          <AuthForm action={updateAssignment} submitLabel="Save changes">
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="assignmentId" value={assignmentId} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" defaultValue={assignment.title} required />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="dueAt">Due date</Label>
                <DueDatePicker
                  id="dueAt"
                  defaultValue={toLocalInputValue(assignment.due_at)}
                  termEndsOn={termEndsOn}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="pointsPossible">Points</Label>
                <Input
                  id="pointsPossible"
                  name="pointsPossible"
                  type="number"
                  min={1}
                  defaultValue={assignment.points_possible}
                  required
                />
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                name="requiredForCompletion"
                value="1"
                defaultChecked={assignment.is_required_for_completion}
                className="h-4 w-4"
              />
              Required for completion (e.g. the final paper)
            </label>
            <div className="flex flex-col gap-1.5">
              <Label>Instructions</Label>
              <LessonEditorDynamic
                initialMd={assignment.instructions_md}
                name="instructionsMd"
                courseId={courseId}
              />
            </div>
          </AuthForm>
          <form action={deleteAssignment} className="mt-4">
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="assignmentId" value={assignmentId} />
            <ConfirmButton size="sm" message="Delete this assignment?">
              Delete assignment
            </ConfirmButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
