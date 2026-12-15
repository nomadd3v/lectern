// Page for `/courses/[courseId]/manage/settings`.
import { AuthForm } from "@/components/auth-form";
import { DeleteCourseForm } from "@/components/delete-course-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { updateCourse } from "@/lib/actions/courses";
import { PRESETS } from "@/lib/curriculum/presets";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Course settings" };

export default async function CourseSettingsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const { profile, course } = await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const [{ data: cohorts }, { data: staffMembers }] = await Promise.all([
    supabase.from("cohorts").select("id, name").order("sort_order").order("name"),
    profile.role === "admin"
      ? supabase
          .from("profiles")
          .select("id, full_name")
          .in("role", ["instructor", "admin"])
          .eq("status", "approved")
          .order("full_name")
      : Promise.resolve({ data: null }),
  ]);

  return (
    <div className="flex flex-col gap-6">
    <Card>
      <CardHeader>
        <CardTitle>Course settings</CardTitle>
        <CardDescription>
          Students only see this course once it&apos;s
          &nbsp;<strong>live</strong> and they are enrolled.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AuthForm action={updateCourse} submitLabel="Save changes">
          <input type="hidden" name="courseId" value={course.id} />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">Title</Label>
            <Input id="title" name="title" defaultValue={course.title} required />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              defaultValue={course.description}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="status">Status</Label>
            <select
              id="status"
              name="status"
              defaultValue={course.status}
              className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="draft">Hidden while you build it</option>
              <option value="published">Live for enrolled students</option>
              <option value="archived">Archived (read-only for alumni)</option>
            </select>
          </div>
          {profile.role === "admin" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="instructorId">Instructor</Label>
              <select
                id="instructorId"
                name="instructorId"
                defaultValue={course.instructor_id}
                className="h-9 rounded-md border border-input bg-card px-3 text-sm"
              >
                {(staffMembers ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {profile.role === "admin" && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="curriculumPreset">Curriculum preset</Label>
              <select
                id="curriculumPreset"
                name="curriculumPreset"
                defaultValue={course.curriculum_preset ?? ""}
                className="h-9 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="">Use the organisation default</option>
                {PRESETS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                Sets the audience, reading level, quiz style and worksheet activities the Import
                tab uses for this course. Instructors can still pick another preset per import.
              </p>
            </div>
          )}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lecturerName">Recorded lecturer (if different)</Label>
            <Input
              id="lecturerName"
              name="lecturerName"
              maxLength={120}
              defaultValue={course.lecturer_name ?? ""}
              placeholder="Leave blank when the instructor teaches the videos"
            />
          </div>
          {profile.role === "admin" && (
            <div className="flex flex-col gap-2 rounded-md border border-border p-3">
              <input type="hidden" name="feeField" value="1" />
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  name="chargeFee"
                  value="1"
                  defaultChecked={course.billing_enabled}
                  className="h-4 w-4"
                />
                Bill students online for this course
              </label>
              <p className="text-xs text-muted-foreground">
                Prices are set in one place: Recorded $175 in full or 4 payments of $50;
                Live $280 in full or 4 payments of $75 (students can buy Live from March 2027). Each payment unlocks
                the next four weeks of lessons. All fees are non-refundable.
                Unchecked means students are not billed online for this course.
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="startsOn">First class (start date)</Label>
              <Input
                id="startsOn"
                name="startsOn"
                type="date"
                defaultValue={course.starts_on ?? ""}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="endsOn">Last class (end date)</Label>
              <Input
                id="endsOn"
                name="endsOn"
                type="date"
                defaultValue={course.ends_on ?? ""}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="passThresholdPct">Pass threshold (%)</Label>
            <Input
              id="passThresholdPct"
              name="passThresholdPct"
              type="number"
              min={0}
              max={100}
              step="0.5"
              className="w-28"
              defaultValue={Number(course.pass_threshold_pct)}
              required
            />
            <p className="text-xs text-muted-foreground">
              A student passes with a course grade at or above this and every
              assignment/quiz marked &ldquo;required for completion&rdquo;
              submitted. Completing below the bar needs a written reason.
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cohortId">Term</Label>
            <select
              id="cohortId"
              name="cohortId"
              defaultValue={course.cohort_id ?? ""}
              className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="">No term yet</option>
              {(cohorts ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </AuthForm>
      </CardContent>
    </Card>
    {profile.role === "admin" && (
      <Card className="border-destructive/50">
        <CardHeader>
          <CardTitle>Danger zone</CardTitle>
          <CardDescription>
            To take the course offline without deleting it, set its status
            above instead. Deleting hides the course and all of its lessons,
            assignments, quizzes, discussions, and student work from
            everyone — an admin can restore it, nothing is ever lost.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteCourseForm courseId={course.id} courseTitle={course.title} />
        </CardContent>
      </Card>
    )}
    </div>
  );
}
