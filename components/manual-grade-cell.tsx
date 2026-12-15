// Component: manual grade cell.
"use client";

import { useActionState, useRef } from "react";
import { useReportSave } from "@/components/save-status";
import { scoreManualItem } from "@/lib/actions/grade-categories";

/**
 * One gradebook cell for a manual grade item (Participation and friends,
 * ADR-017): the instructor types a score straight into the grid. There is no
 * student-facing submission for these — this IS the whole grading surface.
 * Blank saves as "not graded" (manual grades are never deleted, ADR-002).
 */
export function ManualGradeCell({
  courseId,
  itemId,
  studentId,
  score,
  pointsPossible,
  label,
}: {
  courseId: string;
  itemId: string;
  studentId: string;
  score: number | null;
  pointsPossible: number;
  /** Accessible name, e.g. "Participation for Jane Doe". */
  label?: string;
}): React.ReactElement {
  const [state, formAction, pending] = useActionState(scoreManualItem, null);
  const formRef = useRef<HTMLFormElement>(null);
  // Feeds the gradebook's "Saving… / All changes saved" line (no-op elsewhere).
  useReportSave(pending, Boolean(state?.error));

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-0.5">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="studentId" value={studentId} />
      <input
        type="number"
        name="score"
        step="0.01"
        min={0}
        max={pointsPossible}
        defaultValue={score ?? ""}
        disabled={pending}
        placeholder="—"
        aria-label={`${label ? `${label}, score` : "Score"} out of ${pointsPossible}`}
        aria-invalid={state?.error ? true : undefined}
        onBlur={(e) => {
          if (e.currentTarget.value !== String(score ?? "")) {
            formRef.current?.requestSubmit();
          }
        }}
        className="h-9 w-20 rounded-md border border-input bg-card px-2 text-right text-sm tabular-nums focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50 aria-invalid:border-destructive"
      />
      {state?.error && (
        <span className="text-xs text-destructive" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
