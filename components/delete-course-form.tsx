// Component: delete course form.
"use client";

import { useState } from "react";
import { ConfirmButton } from "@/components/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteCourse } from "@/lib/actions/courses";

/**
 * Type-the-title-to-confirm course deletion (admin-only surface). Deletion is
 * soft: the course and everything in it disappear from the LMS for all roles;
 * restore requires a database administrator (ADR-002).
 */
export function DeleteCourseForm({
  courseId,
  courseTitle,
}: {
  courseId: string;
  courseTitle: string;
}): React.ReactElement {
  const [typed, setTyped] = useState("");
  const matches = typed === courseTitle;

  return (
    <form action={deleteCourse} className="flex flex-col gap-3">
      <input type="hidden" name="courseId" value={courseId} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm-title">
          Type <strong>{courseTitle}</strong> to confirm
        </Label>
        <Input
          id="confirm-title"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
        />
      </div>
      <ConfirmButton
        disabled={!matches}
        className="self-start"
        message="Delete this course and all of its content?"
        objectName={courseTitle}
        description="Lessons, assignments, quizzes, discussions and grades disappear for every role. Only a database administrator can restore them."
        confirmLabel="Delete course"
      >
        Delete course
      </ConfirmButton>
    </form>
  );
}
