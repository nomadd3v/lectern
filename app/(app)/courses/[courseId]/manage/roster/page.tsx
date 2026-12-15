// Page for `/courses/[courseId]/manage/roster`.
import Link from "next/link";
import { CheckCircle2, RotateCcw, UserMinus, UserPlus } from "lucide-react";
import { GuideLink } from "@/components/guide-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  dropStudent,
  enrollStudent,
  setCourseCompletion,
  setEnrollmentPacing,
} from "@/lib/actions/courses";
import { requireCourseInstructor } from "@/lib/auth";
import { completionStatuses } from "@/lib/gradebook";
import { fmtPct } from "@/lib/grades";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { formatPacingDate, paceLabel, projectedFinish } from "@/lib/pacing";

export const metadata = { title: "Roster" };

export default async function RosterPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const { course } = await requireCourseInstructor(courseId);
  const threshold = Number(course.pass_threshold_pct);
  const supabase = await createClient();

  const [{ data: enrollments }, { data: members }, { count: lessonCount }] = await Promise.all([
    supabase
      .from("enrollments")
      .select(
        "id, student_id, status, created_at, completed_at, completion_override_reason, start_on, pace, profiles!enrollments_student_id_fkey(full_name, email)",
      )
      .eq("course_id", courseId)
      .order("created_at"),
    supabase
      .from("profiles")
      .select("id, full_name, email, role")
      .eq("status", "approved")
      .order("full_name"),
    supabase
      .from("lessons")
      .select("id", { count: "exact", head: true })
      .eq("course_id", courseId)
      .not("published_at", "is", null)
      .is("deleted_at", null),
  ]);

  const active = (enrollments ?? []).filter((e) => e.status === "active");
  const dropped = (enrollments ?? []).filter((e) => e.status === "dropped");
  const enrolledIds = new Set(active.map((e) => e.student_id));
  const statuses = await completionStatuses(
    courseId,
    threshold,
    active.map((e) => e.student_id),
  );
  const ready = active.filter(
    (e) => !e.completed_at && statuses.get(e.student_id)?.passing,
  );
  const enrollable = (members ?? []).filter(
    (m) => m.role === "student" && !enrolledIds.has(m.id),
  );

  return (
    <div className="flex flex-col gap-6">
      <GuideLink slug="roster-and-accounts" label="How do enrolling and dropping work?" />
      <Card>
        <CardHeader>
          <CardTitle>Ready to complete ({ready.length})</CardTitle>
          <CardDescription>
            Passing: course grade at or above {threshold}% and every required
            item submitted. Completing issues the certificate.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {ready.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nobody is waiting to be completed.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {ready.map((e) => (
                <li
                  key={e.id}
                  className="flex items-center gap-3 rounded-md border border-border px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1 font-medium">
                    {e.profiles?.full_name}{" "}
                    <span className="font-normal text-muted-foreground">
                      {fmtPct(statuses.get(e.student_id)?.grade ?? null)}
                    </span>
                  </span>
                  <form action={setCourseCompletion}>
                    <input type="hidden" name="courseId" value={courseId} />
                    <input
                      type="hidden"
                      name="studentId"
                      value={e.student_id}
                    />
                    <input type="hidden" name="completed" value="true" />
                    <Button size="sm" type="submit">
                      <CheckCircle2 className="h-4 w-4" /> Mark complete
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Enrolled students ({active.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {active.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nobody is enrolled yet — add students below.
            </p>
          ) : (
            <Table caption="Enrolled students" stackOnMobile>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Enrolled</TableHead>
                  <TableHead>Start &amp; pace</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {active.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">
                      <Link
                        href={`/transcripts/${e.student_id}`}
                        className="hover:underline"
                        title="View transcript"
                      >
                        {e.profiles?.full_name}
                      </Link>
                    </TableCell>
                    <TableCell label="Email">{e.profiles?.email}</TableCell>
                    <TableCell label="Enrolled">
                      {formatDate(e.created_at)}
                    </TableCell>
                    <TableCell label="Start &amp; pace">
                      {e.start_on && (
                        <span className="mb-1.5 block text-xs text-muted-foreground">
                          Started {formatPacingDate(e.start_on)} · {paceLabel(e.pace)}
                          {projectedFinish(e, lessonCount ?? 0)
                            ? ` · finishes around ${formatPacingDate(projectedFinish(e, lessonCount ?? 0) as string)}`
                            : ""}
                        </span>
                      )}
                      <form action={setEnrollmentPacing} className="flex flex-wrap items-center gap-1.5">
                        <input type="hidden" name="courseId" value={courseId} />
                        <input type="hidden" name="studentId" value={e.student_id} />
                        <Input
                          type="date"
                          name="startOn"
                          defaultValue={e.start_on ?? ""}
                          aria-label={`Start date for ${e.profiles?.full_name}`}
                          className="h-8 w-auto text-xs"
                        />
                        <select
                          name="pace"
                          defaultValue={e.pace ?? ""}
                          aria-label={`Pace for ${e.profiles?.full_name}`}
                          className="h-8 rounded-md border border-input bg-card px-2 text-xs"
                        >
                          <option value="">Standard (1/week)</option>
                          <option value="intensive">Intensive (2/week)</option>
                        </select>
                        <Button size="sm" variant="outline" type="submit">
                          Save
                        </Button>
                      </form>
                      {!e.start_on && (
                        <span className="mt-1 block text-xs text-muted-foreground">
                          No start date: everything published is open.
                        </span>
                      )}
                    </TableCell>
                    <TableCell label="Completed">
                      {e.completed_at ? (
                        <Link href={`/certificates/${e.id}`}>
                          <Badge variant="success">
                            {formatDate(e.completed_at)}
                          </Badge>
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">
                          {statuses.get(e.student_id)?.passing
                            ? "Ready"
                            : (statuses.get(e.student_id)?.reasons.join("; ") ??
                              "—")}
                        </span>
                      )}
                      {e.completed_at && e.completion_override_reason && (
                        <span
                          className="mt-1 block text-xs text-muted-foreground"
                          title={e.completion_override_reason}
                        >
                          Override: {e.completion_override_reason}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-2 max-sm:justify-start max-sm:pt-1">
                        {!e.completed_at &&
                          !statuses.get(e.student_id)?.passing && (
                            <details className="text-left">
                              <summary className="cursor-pointer rounded-md border border-border px-3 py-1.5 text-sm">
                                Complete anyway
                              </summary>
                              <form
                                action={setCourseCompletion}
                                className="mt-2 flex flex-col gap-2"
                              >
                                <input
                                  type="hidden"
                                  name="courseId"
                                  value={courseId}
                                />
                                <input
                                  type="hidden"
                                  name="studentId"
                                  value={e.student_id}
                                />
                                <input
                                  type="hidden"
                                  name="completed"
                                  value="true"
                                />
                                <Input
                                  name="overrideReason"
                                  placeholder="Written reason (10+ characters)"
                                  minLength={10}
                                  required
                                  aria-label="Override reason"
                                />
                                <Button
                                  size="sm"
                                  variant="outline"
                                  type="submit"
                                >
                                  <CheckCircle2 className="h-4 w-4" /> Override
                                  and complete
                                </Button>
                              </form>
                            </details>
                          )}
                        {(e.completed_at ||
                          statuses.get(e.student_id)?.passing) && (
                          <form action={setCourseCompletion}>
                            <input
                              type="hidden"
                              name="courseId"
                              value={courseId}
                            />
                            <input
                              type="hidden"
                              name="studentId"
                              value={e.student_id}
                            />
                            <input
                              type="hidden"
                              name="completed"
                              value={e.completed_at ? "false" : "true"}
                            />
                            <Button size="sm" variant="outline" type="submit">
                              {e.completed_at ? (
                                <>
                                  <RotateCcw className="h-4 w-4" /> Undo
                                  complete
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="h-4 w-4" /> Mark
                                  complete
                                </>
                              )}
                            </Button>
                          </form>
                        )}
                        <form action={dropStudent}>
                          <input
                            type="hidden"
                            name="courseId"
                            value={courseId}
                          />
                          <input
                            type="hidden"
                            name="studentId"
                            value={e.student_id}
                          />
                          <Button size="sm" variant="outline" type="submit">
                            <UserMinus className="h-4 w-4" /> Drop
                          </Button>
                        </form>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {dropped.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Dropped ({dropped.length})</CardTitle>
            <CardDescription>
              Their work is kept; re-enrolling restores access and any
              completion already stamped.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table caption="Dropped students" stackOnMobile>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dropped.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">
                      {e.profiles?.full_name}
                    </TableCell>
                    <TableCell label="Email">{e.profiles?.email}</TableCell>
                    <TableCell label="Completed">
                      {e.completed_at ? (
                        <Badge variant="success">
                          {formatDate(e.completed_at)}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <form action={enrollStudent}>
                        <input type="hidden" name="courseId" value={courseId} />
                        <input
                          type="hidden"
                          name="studentId"
                          value={e.student_id}
                        />
                        <Button size="sm" variant="outline" type="submit">
                          <UserPlus className="h-4 w-4" /> Re-enroll
                        </Button>
                      </form>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Add students</CardTitle>
          <CardDescription>
            Approved students not yet in this course.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {enrollable.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Every approved student is already enrolled.{" "}
              <Badge variant="outline">Tip</Badge> approve new signups under
              Admin → Users first.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {enrollable.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center gap-3 rounded-md border border-border px-3 py-2 text-sm"
                >
                  <span className="min-w-0 flex-1">
                    <span className="font-medium">{m.full_name}</span>{" "}
                    <span className="text-muted-foreground">({m.email})</span>
                  </span>
                  <form action={enrollStudent}>
                    <input type="hidden" name="courseId" value={courseId} />
                    <input type="hidden" name="studentId" value={m.id} />
                    <Button size="sm" type="submit">
                      <UserPlus className="h-4 w-4" /> Enroll
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
