// Component: grade category select.
"use client";

import { useActionState, useRef } from "react";
import { setItemCategory } from "@/lib/actions/grade-categories";
import type { GradeCategory } from "@/lib/grades";

/**
 * Assigns one graded item (assignment / quiz / manual item) to a grade
 * category. Saves on change — there is nothing else on the row to submit.
 */
export function GradeCategorySelect({
  courseId,
  itemKind,
  itemId,
  categoryId,
  categories,
}: {
  courseId: string;
  itemKind: "assignment" | "quiz" | "manual";
  itemId: string;
  categoryId: string | null;
  categories: GradeCategory[];
}): React.ReactElement {
  const [state, formAction, pending] = useActionState(setItemCategory, null);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="itemKind" value={itemKind} />
      <input type="hidden" name="itemId" value={itemId} />
      <select
        name="categoryId"
        defaultValue={categoryId ?? ""}
        disabled={pending || categories.length === 0}
        onChange={() => formRef.current?.requestSubmit()}
        className="h-8 rounded-md border border-input bg-card px-2 text-sm disabled:opacity-50"
        aria-label="Grade category"
      >
        <option value="">— none —</option>
        {categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name} ({c.weight}%)
          </option>
        ))}
      </select>
      {pending && <span className="text-xs text-muted-foreground">saving…</span>}
      {state?.error && (
        <span className="text-xs text-destructive" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
