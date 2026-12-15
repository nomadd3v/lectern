// Component: publish course.
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Loader2, Rocket } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { publishCourse } from "@/lib/actions/courses";
import { cn } from "@/lib/utils";

type PreflightCheck = { ok: boolean; message: string };

/**
 * Go-Live dialog for Course Home. Preflight data (lesson/quiz/enrollment
 * counts) is computed server-side by the caller and passed in as props —
 * this component only renders it and confirms. Every item is a warning the
 * instructor can publish through — including zero lessons, which is normal
 * for a course that is taught live online and not yet built out here (the syllabus lives in Resources).
 */
export function PublishCourse({
  courseId,
  courseTitle,
  lessonsCount,
  emptyQuizTitles,
  studentsEnrolled,
}: {
  courseId: string;
  courseTitle: string;
  lessonsCount: number;
  emptyQuizTitles: string[];
  studentsEnrolled: number;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  const checks: PreflightCheck[] = [
    lessonsCount === 0
      ? {
          ok: false,
          message:
            "There are no lessons yet — students will only see the syllabus and resources. That's fine for a course whose live class is online and whose recordings aren't posted yet.",
        }
      : {
          ok: true,
          message: `${lessonsCount} lesson${lessonsCount === 1 ? "" : "s"} ready.`,
        },
    ...emptyQuizTitles.map((title) => ({
      ok: false,
      message: `“${title}” has no questions yet — students would open a blank quiz.`,
    })),
    studentsEnrolled === 0
      ? {
          ok: false,
          message:
            "Nobody is enrolled yet — the course will be live but no one can see it until you enroll students.",
        }
      : {
          ok: true,
          message: `${studentsEnrolled} student${studentsEnrolled === 1 ? "" : "s"} enrolled.`,
        },
  ];
  const hasWarnings = checks.some((c) => !c.ok);

  function handlePublish(): void {
    setError(null);
    startTransition(async () => {
      const result = await publishCourse({ courseId });
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        className="bg-success text-white hover:bg-success/90"
        onClick={() => setOpen(true)}
      >
        <Rocket className="h-4 w-4" /> Go live
      </Button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <Card className="w-full max-w-md">
            <CardHeader>
              <CardTitle>Ready to go live?</CardTitle>
              <p className="text-sm text-muted-foreground">
                We checked {courseTitle} for you:
              </p>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <ul className="flex flex-col gap-2">
                {checks.map((c, i) => (
                  <li
                    key={i}
                    className={cn(
                      "flex items-start gap-2 text-sm",
                      !c.ok && "text-amber-800"
                    )}
                  >
                    {c.ok ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <span>{c.message}</span>
                  </li>
                ))}
              </ul>
              {error && (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setOpen(false)}
                  disabled={pending}
                >
                  Not yet
                </Button>
                <Button
                  type="button"
                  className="bg-success text-white hover:bg-success/90"
                  disabled={pending}
                  onClick={handlePublish}
                >
                  {pending && <Loader2 className="h-4 w-4 animate-spin" />}
                  {hasWarnings ? "Go live anyway" : "Go live"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}
