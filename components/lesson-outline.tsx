// Component: lesson outline.
"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, GripVertical, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { moveLesson, reorderLessons } from "@/lib/actions/lessons";
import { cn } from "@/lib/utils";

type LessonRow = {
  id: string;
  title: string;
  section_title: string | null;
  published_at: string | null;
};

/**
 * Drag-and-drop lesson outline. Dropping commits the new order via the
 * reorderLessons batch action (optimistic — the drop already shows the new
 * order locally). The up/down buttons are a full keyboard/no-JS fallback:
 * they submit through the existing moveLesson server action unchanged, same
 * as the pre-v2 lessons list. Local order re-syncs from props whenever the
 * server sends fresh data (either action revalidates the page).
 */
export function LessonOutline({
  courseId,
  lessons,
}: {
  courseId: string;
  lessons: LessonRow[];
}): React.ReactElement {
  const [order, setOrder] = useState(lessons);
  // Re-sync local order when the server sends fresh `lessons` (either
  // action revalidates the page) — the React-recommended "adjust state
  // during render" pattern, not an effect, so it can't cascade renders.
  const [syncedLessons, setSyncedLessons] = useState(lessons);
  if (lessons !== syncedLessons) {
    setSyncedLessons(lessons);
    setOrder(lessons);
  }
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function commit(next: LessonRow[]): void {
    setOrder(next);
    setError(null);
    startTransition(async () => {
      const result = await reorderLessons({
        courseId,
        orderedIds: next.map((l) => l.id),
      });
      if (result.error) {
        setError(result.error);
        router.refresh();
      }
    });
  }

  function handleDrop(targetIndex: number): void {
    if (dragIndex === null || dragIndex === targetIndex) {
      setDragIndex(null);
      return;
    }
    const next = [...order];
    const [moved] = next.splice(dragIndex, 1);
    next.splice(targetIndex, 0, moved);
    setDragIndex(null);
    commit(next);
  }

  if (order.length === 0) {
    return (
      <p className="py-8 text-center text-sm text-muted-foreground">
        No lessons yet. Add the first one.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {error && <p className="text-sm text-destructive">{error}</p>}
      <ol className="flex flex-col divide-y divide-border">
        {order.map((lesson, i) => (
          <li
            key={lesson.id}
            draggable
            onDragStart={() => setDragIndex(i)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => handleDrop(i)}
            onDragEnd={() => setDragIndex(null)}
            className={cn(
              "flex items-center gap-2 py-2",
              dragIndex === i && "opacity-40"
            )}
          >
            <GripVertical
              className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground"
              aria-hidden
            />
            <span className="w-6 text-right text-xs text-muted-foreground">
              {i + 1}.
            </span>
            <div className="min-w-0 flex-1">
              {lesson.section_title && (
                <p className="text-xs uppercase tracking-wide text-muted-foreground">
                  {lesson.section_title}
                </p>
              )}
              <p className="truncate text-sm font-medium">{lesson.title}</p>
            </div>
            <Badge variant={lesson.published_at ? "success" : "warning"}>
              {lesson.published_at ? "Visible" : "Draft"}
            </Badge>
            <form action={moveLesson}>
              <input type="hidden" name="courseId" value={courseId} />
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input type="hidden" name="direction" value="up" />
              <Button
                size="icon"
                variant="ghost"
                disabled={i === 0 || pending}
                aria-label={`Move “${lesson.title}” up`}
              >
                <ArrowUp className="h-4 w-4" />
              </Button>
            </form>
            <form action={moveLesson}>
              <input type="hidden" name="courseId" value={courseId} />
              <input type="hidden" name="lessonId" value={lesson.id} />
              <input type="hidden" name="direction" value="down" />
              <Button
                size="icon"
                variant="ghost"
                disabled={i === order.length - 1 || pending}
                aria-label={`Move “${lesson.title}” down`}
              >
                <ArrowDown className="h-4 w-4" />
              </Button>
            </form>
            <Link href={`/courses/${courseId}/manage/lessons/${lesson.id}`}>
              <Button size="icon" variant="outline" aria-label={`Edit “${lesson.title}”`}>
                <Pencil className="h-4 w-4" />
              </Button>
            </Link>
          </li>
        ))}
      </ol>
    </div>
  );
}
