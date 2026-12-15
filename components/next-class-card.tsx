// Component: next class card.
import Link from "next/link";
import { CalendarClock, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatEt, JOIN_CLOSES_MS, sessionPhase } from "@/lib/sessions";
import { RECORDING_NOTICE } from "@/lib/billing-terms";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type NextClass = {
  id: string;
  course_id: string;
  title: string;
  live_at: string;
  live_url: string | null;
  courses: { title: string } | null;
};

/**
 * The soonest class (by lessons.live_at) across the given courses that has not
 * ended yet (a class stays "next" until 3 h after it starts). Visibility is RLS:
 * students only ever see published lessons of published courses they can read.
 * `excludeCourseIds` drops courses the student takes Recorded (no live class for them).
 */
export async function getNextClass(
  supabase: Supabase,
  courseIds: string[],
  opts: { publishedOnly: boolean; excludeLessonIds?: Set<string>; excludeCourseIds?: Set<string> }
): Promise<NextClass | null> {
  const ids = courseIds.filter((id) => !opts.excludeCourseIds?.has(id));
  if (ids.length === 0) return null;
  const since = new Date(Date.now() - JOIN_CLOSES_MS).toISOString();
  let q = supabase
    .from("lessons")
    .select("id, course_id, title, live_at, live_url, courses(title)")
    .in("course_id", ids)
    .gte("live_at", since)
    .order("live_at")
    .limit(20);
  if (opts.publishedOnly) q = q.not("published_at", "is", null);
  const { data } = await q;
  // Skip lessons a paced student has not unlocked yet (ADR-021).
  const row = data?.find((r) => !opts.excludeLessonIds?.has(r.id));
  if (!row || !row.live_at) return null;
  return { ...row, live_at: row.live_at };
}

export function NextClassCard({
  next,
  showCourse = true,
}: {
  next: NextClass | null;
  showCourse?: boolean;
}): React.ReactElement | null {
  if (!next) return null;
  const phase = sessionPhase(next.live_at);
  const lessonHref = `/courses/${next.course_id}/lessons/${next.id}`;
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-4 p-5">
        <span
          aria-hidden
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink"
        >
          <CalendarClock className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-0.5">
            {phase === "live" ? "Class is on now" : "Next class"}
          </p>
          <p className="truncate font-semibold">{next.title}</p>
          <p className="text-xs text-muted-foreground">{RECORDING_NOTICE}</p>
          <p className="truncate text-sm text-muted-foreground">
            {[showCourse ? next.courses?.title : null, formatEt(next.live_at)]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {phase === "live" ? (
          next.live_url ? (
            <a
              href={next.live_url}
              target="_blank"
              rel="noreferrer noopener"
              className={buttonVariants()}
            >
              <Video className="h-4 w-4" /> Join live class
            </a>
          ) : (
            <Badge variant="warning" dot>
              Link coming soon
            </Badge>
          )
        ) : (
          <Link href={lessonHref} className={buttonVariants({ variant: "outline" })}>
            Details
          </Link>
        )}
      </CardContent>
    </Card>
  );
}
