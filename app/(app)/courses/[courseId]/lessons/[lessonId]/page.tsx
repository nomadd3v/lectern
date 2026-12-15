// Page for `/courses/[courseId]/lessons/[lessonId]`.
import { notFound } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Lock,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Markdown, getYouTubeId, YouTubeEmbed } from "@/components/markdown";
import { SessionEmbed } from "@/components/session-embed";
import { StreamPlayer } from "@/components/stream-player";
import { grantLessonPlayback } from "@/lib/video/playback";
import { isStreamConfigured } from "@/lib/video";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { formatEt, sessionPhase } from "@/lib/sessions";
import { LessonNotes } from "@/components/lesson-notes";
import { PresentButton } from "@/components/present-mode";
import { toggleLessonComplete } from "@/lib/actions/lessons";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { viewerHref, viewerKind } from "@/lib/file-viewer";
import { officePreloadUrls } from "@/lib/office-preload";
import { OfficeActions } from "@/components/office-actions";
import { warmOfficeViewer } from "@/components/office-warmup";
import { formatBytes } from "@/lib/format-bytes";
import { extractOutline } from "@/lib/heading-outline";
import { formatPacingDate, isPaced, lessonAccess, todayEastern } from "@/lib/pacing";
import { applyEntitlement } from "@/lib/entitlement";
import { loadEntitlements } from "@/lib/entitlement-server";
import { RECORDING_NOTICE } from "@/lib/billing-terms";

export const metadata = { title: "Lesson" };

export default async function LessonPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, lessonId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [
    { data: lesson },
    { data: attachments },
    { data: completion },
    { data: siblings },
    { data: allDone },
    { data: enrollment },
    { data: note },
  ] = await Promise.all([
      supabase
        .from("lessons")
        .select("*")
        .eq("id", lessonId)
        .eq("course_id", courseId)
        .maybeSingle(),
      supabase
        .from("lesson_attachments")
        .select("*")
        .eq("lesson_id", lessonId)
        .order("sort_order")
        .order("created_at"),
      supabase
        .from("lesson_completions")
        .select("lesson_id")
        .eq("lesson_id", lessonId)
        .eq("student_id", profile.id)
        .maybeSingle(),
      // Same list (and order) the course overview shows — for prev/next.
      supabase
        .from("lessons")
        .select("id, title, section_title, recording_url, stream_video_uid, published_at")
        .eq("course_id", courseId)
        .order("sort_order"),
      // Every lesson this viewer has finished — ticks in the lesson rail.
      supabase
        .from("lesson_completions")
        .select("lesson_id")
        .eq("student_id", profile.id),
      supabase
        .from("enrollments")
        .select("start_on, pace, completed_at, tier")
        .eq("course_id", courseId)
        .eq("student_id", profile.id)
        .eq("status", "active")
        .maybeSingle(),
      // The viewer's own private note (RLS: owner-only; staff never read these).
      supabase
        .from("lesson_notes")
        .select("body_md, body_json, updated_at")
        .eq("lesson_id", lessonId)
        .eq("student_id", profile.id)
        .is("deleted_at", null)
        .maybeSingle(),
    ]);
  if (!lesson) notFound();
  const student = !isStaff(profile) || (await viewingAsStudent());
  // View-as-student must not show a draft lesson staff can still read.
  if (student && !lesson.published_at) notFound();

  // Rolling starts (ADR-021): a paced student sees lessons only once unlocked.
  // Staff and view-as-student (no enrollment) see everything. RLS does not
  // enforce this; it is an app-level gate.
  const pacing =
    student && enrollment && !enrollment.completed_at && isPaced(enrollment)
      ? enrollment
      : null;
  // Payment lock (each installment opens the next four weeks), combined with the date lock.
  // Staff, view-as-student and completed (alumni) enrolments are never payment-locked.
  const payLocked =
    student && enrollment && !enrollment.completed_at
      ? ((await loadEntitlements(supabase, profile.id, [courseId])).get(courseId) ?? Infinity)
      : Infinity;
  const publishedIds = (siblings ?? []).filter((l) => l.published_at).map((l) => l.id);
  const access = applyEntitlement(
    lessonAccess(pacing, publishedIds, todayEastern()),
    publishedIds,
    payLocked
  );
  // The Live class card is for Live students; Recorded students never see it.
  const showLive = !(student && enrollment?.tier === "recorded");
  const thisAccess = access.get(lessonId);
  if (thisAccess?.locked) {
    return (
      <div className="flex max-w-2xl flex-col gap-6">
        <Link
          href={`/courses/${courseId}`}
          className="focus-ring eyebrow flex w-fit items-center gap-1.5 rounded-sm hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to the course
        </Link>
        <h2 className="font-display text-[26px] font-black leading-[1.12] tracking-[-0.014em] sm:text-[30px]">
          {lesson.title}
        </h2>
        <Card>
          <CardContent className="flex items-start gap-4 p-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
              <Lock className="h-5 w-5" />
            </span>
            <div>
              {thisAccess.lockedBy === "payment" ? (
                <>
                  <p className="font-semibold">This lesson opens with your next payment.</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Each payment opens the next four weeks of lessons. Finish the
                    lessons that are open, then make your next payment to continue.
                  </p>
                  <Link href="/billing" className={buttonVariants({ className: "mt-3" })}>
                    Go to billing
                  </Link>
                </>
              ) : (
                <>
                  <p className="font-semibold">
                    This lesson unlocks on{" "}
                    {thisAccess.unlocksOn ? formatPacingDate(thisAccess.unlocksOn) : "a later date"}.
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    A new lesson opens each week. Finish the lessons that are open,
                    and this one will be here when it is time.
                  </p>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const streamOn = isStreamConfigured();
  // Gated class video (ADR-025). Any failure falls through to the recording_url card.
  const playback = lesson.stream_video_uid
    ? await grantLessonPlayback(courseId, lessonId).catch((err) => {
        console.error("[video] grant failed:", err instanceof Error ? err.message : err);
        return null;
      })
    : null;

  // Signed URLs are generated under the requesting user's session — the
  // Storage RLS policy is the download authz.
  const files = (attachments ?? []).filter((a) => a.kind === "file");
  if (files.some((f) => viewerKind(f.mime_type, f.storage_path) === "office")) warmOfficeViewer();
  const signed = new Map<string, string>();
  for (const file of files) {
    if (!file.storage_path) continue;
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(file.storage_path, 3600, { download: true });
    if (data) signed.set(file.id, data.signedUrl);
  }
  const msUrls = await officePreloadUrls(
    supabase,
    files.filter((f) => viewerKind(f.mime_type, f.storage_path) === "office"),
  );
  const links = (attachments ?? []).filter((a) => a.kind === "link");
  const videos = links.filter((l) => l.url && getYouTubeId(l.url));
  const plainLinks = links.filter((l) => !l.url || !getYouTubeId(l.url));

  // Pre-resolve every `storage://<path>` image ref in the lesson body to a
  // signed URL, same pattern as the manage composer page — without this,
  // composer-inserted images render with an empty src for students.
  const storagePaths = Array.from(
    new Set(
      [...lesson.content_md.matchAll(/storage:\/\/([^)\s]+)/g)].map((m) => m[1])
    )
  );
  const storageImageMap: Record<string, string> = {};
  for (const path of storagePaths) {
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(path, 3600);
    if (data) storageImageMap[path] = data.signedUrl;
  }
  const phase = lesson.live_at ? sessionPhase(lesson.live_at) : null;
  const completed = Boolean(completion);
  const order = (siblings ?? []).filter((l) => !student || l.published_at);
  const index = order.findIndex((l) => l.id === lessonId);
  const prev = index > 0 ? order[index - 1] : null;
  const next = index >= 0 && index < order.length - 1 ? order[index + 1] : null;
  const outline = extractOutline(lesson.content_md);
  const section = index >= 0 ? order[index].section_title : null;
  const doneSet = new Set((allDone ?? []).map((c) => c.lesson_id));
  const doneCount = order.filter((l) => doneSet.has(l.id)).length;

  // Rendered twice — header (≥sm) and the sticky bottom bar (<sm) — but it is
  // the same form posting the same action; only one is ever visible.
  const completeForm = (
    className?: string,
    touch = false
  ): React.ReactElement => (
    <form action={toggleLessonComplete} className={className}>
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="lessonId" value={lessonId} />
      <input
        type="hidden"
        name="completed"
        value={completed ? "false" : "true"}
      />
      <Button
        type="submit"
        variant={completed ? "secondary" : "default"}
        size={touch ? "touch" : "default"}
        className="w-full"
      >
        <CheckCircle2 className="h-4 w-4" />
        {completed ? "Completed ✓ (undo)" : "Mark complete"}
      </Button>
    </form>
  );

  return (
    <div
      className={
        student ? "flex flex-col gap-6 max-sm:pb-20" : "flex flex-col gap-6"
      }
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {index >= 0 && (
            <p className="eyebrow mb-1.5">
              Lesson {index + 1} of {order.length}
              {section ? ` · ${section}` : ""}
            </p>
          )}
          <h2 className="font-display text-[26px] font-black leading-[1.12] tracking-[-0.014em] [overflow-wrap:anywhere] sm:text-[30px]">
            {lesson.title}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PresentButton
            content={lesson.content_md}
            storageImageMap={storageImageMap}
          />
          {student && completeForm("max-sm:hidden")}
        </div>
      </header>

      <div className="grid grid-cols-1 gap-6 min-[1100px]:grid-cols-[15rem_minmax(0,1fr)] min-[1100px]:gap-7">
        <aside className="hidden min-[1100px]:block print:hidden">
          <div className="sticky top-6 flex flex-col gap-5">
            <Card className="overflow-hidden">
              <div className="px-4 pb-3 pt-4">
                <p className="font-display text-[15px] font-bold">Lessons</p>
                <p className="text-xs text-muted-foreground">
                  {index >= 0 ? `Lesson ${index + 1} of ${order.length}` : `${order.length} lessons`}
                  {student && order.length > 0 ? ` · ${doneCount} done` : ""}
                </p>
                {student && order.length > 0 && (
                  <span className="mt-2.5 block h-1.5 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-full rounded-full bg-primary"
                      style={{ width: `${Math.round((doneCount / order.length) * 100)}%` }}
                    />
                  </span>
                )}
              </div>
              <ol className="flex flex-col text-[13.5px]">
                {order.map((l, i) => {
                  const current = l.id === lessonId;
                  const isDone = student && doneSet.has(l.id);
                  const railLock = access.get(l.id);
                  if (railLock?.locked) {
                    return (
                      <li key={l.id} className="border-t border-border">
                        <div
                          aria-disabled="true"
                          className="flex items-center gap-2.5 px-4 py-2.5 text-muted-foreground"
                        >
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted">
                            <Lock className="h-3 w-3" />
                            <span className="sr-only">Locked:</span>
                          </span>
                          <span className="min-w-0 flex-1 truncate">{l.title}</span>
                          <span className="text-[11px] font-semibold">
                            {railLock.unlocksOn ? formatPacingDate(railLock.unlocksOn) : ""}
                          </span>
                        </div>
                      </li>
                    );
                  }
                  return (
                    <li key={l.id} className="border-t border-border">
                      <Link
                        href={`/courses/${courseId}/lessons/${l.id}`}
                        aria-current={current ? "page" : undefined}
                        className={
                          "focus-ring flex items-center gap-2.5 px-4 py-2.5 transition-colors focus-visible:outline-offset-[-2px] " +
                          (current
                            ? "bg-primary-soft font-semibold text-primary-ink"
                            : "hover:bg-muted/60")
                        }
                      >
                        {isDone && !current ? (
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-success-soft text-success-ink">
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                        ) : (
                          <span
                            className={
                              "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold " +
                              (current ? "bg-primary text-white" : "bg-muted text-muted-foreground")
                            }
                          >
                            {i + 1}
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate">{l.title}</span>
                        {(l.recording_url || (streamOn && l.stream_video_uid)) && (
                          <Video className="h-3.5 w-3.5 shrink-0 text-primary-ink">
                            <title>Recording available</title>
                          </Video>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </Card>
            {outline.length >= 2 && (
              <nav
                aria-label="On this page"
                className="flex flex-col gap-0.5 border-l border-border pl-4 text-sm"
              >
                <p className="eyebrow mb-2">On this page</p>
                {outline.map((h) => (
                  <a
                    key={h.id}
                    href={`#${h.id}`}
                    className={
                      h.depth === 3
                        ? "focus-ring rounded-sm py-1 pl-3 text-muted-foreground [overflow-wrap:anywhere] hover:text-primary-ink"
                        : "focus-ring rounded-sm py-1 text-foreground-soft [overflow-wrap:anywhere] hover:text-primary-ink"
                    }
                  >
                    {h.text}
                  </a>
                ))}
              </nav>
            )}
          </div>
        </aside>
        <div className="flex min-w-0 flex-col gap-6">
          {playback?.ok ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Video className="h-4 w-4 text-primary-ink" /> Recording
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <StreamPlayer
                  courseId={courseId}
                  lessonId={lessonId}
                  embedUrl={playback.grant.embedUrl}
                  expiresAt={playback.grant.expiresAt}
                  title="Class recording"
                />
              </CardContent>
            </Card>
          ) : playback && !playback.ok && playback.reason === "unpaid" ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Lock className="h-4 w-4 text-primary-ink" /> Recording
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">
                  Class recordings open once the payment for this lesson’s four weeks is recorded.
                </p>
                <Link href="/billing" className={buttonVariants({ className: "self-start" })}>
                  Go to billing
                </Link>
              </CardContent>
            </Card>
          ) : lesson.recording_url ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Video className="h-4 w-4 text-primary-ink" /> Recording
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <SessionEmbed
                  url={lesson.recording_url}
                  title="Class recording"
                  linkLabel="Watch the recording"
                />
              </CardContent>
            </Card>
          ) : showLive && lesson.live_at && phase === "live" && lesson.live_url ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Video className="h-4 w-4 text-primary-ink" /> Join live class
                </CardTitle>
                <p className="text-sm text-muted-foreground">
                  {formatEt(lesson.live_at)}. The recording appears here after class.
                </p>
                <p className="text-xs text-muted-foreground">{RECORDING_NOTICE}</p>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <SessionEmbed
                  url={lesson.live_url}
                  title="Live class"
                  linkLabel="Join live class"
                />
                {getYouTubeId(lesson.live_url) && (
                  <a
                    href={lesson.live_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className={buttonVariants({ variant: "outline", className: "self-start" })}
                  >
                    <ExternalLink className="h-4 w-4" /> Open in a new tab
                  </a>
                )}
              </CardContent>
            </Card>
          ) : showLive && lesson.live_at && phase !== "past" ? (
            <Card>
              <CardContent className="flex flex-wrap items-center gap-3 p-5 text-sm">
                <Video className="h-4 w-4 shrink-0 text-primary-ink" />
                <span className="min-w-0 flex-1 font-semibold">
                  Class on {formatEt(lesson.live_at)}
                  <span className="block text-xs font-normal text-muted-foreground">
                    {RECORDING_NOTICE}
                  </span>
                </span>
                {lesson.live_url ? (
                  <a
                    href={lesson.live_url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="focus-ring rounded-sm font-semibold text-primary-ink underline underline-offset-4"
                  >
                    Live class link
                  </a>
                ) : (
                  <Badge variant="neutral">Live link coming soon</Badge>
                )}
              </CardContent>
            </Card>
          ) : showLive && lesson.live_at ? (
            <Card>
              <CardContent className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
                <Video className="h-4 w-4 shrink-0" />
                Class was on {formatEt(lesson.live_at)}. The recording will be posted here.
              </CardContent>
            </Card>
          ) : null}
          {/* Private notes: real students only (staff preview and view-as-student skip it). */}
          {!isStaff(profile) && (
            <LessonNotes
              lessonId={lessonId}
              initialBody={note?.body_md ?? ""}
              initialDoc={note?.body_json ?? null}
              initialSavedAt={note?.updated_at ?? null}
            />
          )}
          {lesson.content_md.trim() && (
            <Card>
              <CardContent className="p-5 sm:p-8">
                <Markdown
                  lessonContext={student ? { courseId, lessonId } : undefined}
                  resolveStorageImage={(path) => storageImageMap[path]}
                  anchorHeadings
                  className="prose-reading"
                >
                  {lesson.content_md}
                </Markdown>
              </CardContent>
            </Card>
          )}
          {videos.map((v) => (
            <Card key={v.id}>
              <CardHeader>
                <CardTitle className="text-base">{v.title}</CardTitle>
              </CardHeader>
              <CardContent>{v.url && <YouTubeEmbed url={v.url} />}</CardContent>
            </Card>
          ))}

          {(files.length > 0 || plainLinks.length > 0) && (
            <Card>
              <CardHeader>
                <CardTitle>Materials</CardTitle>
              </CardHeader>
              <CardContent className="px-0 pb-0 pt-3">
                <ul className="flex flex-col">
                {files.map((f) => (
                  <li
                    key={f.id}
                    className="flex items-center gap-3 border-t border-border px-6 py-3 text-sm"
                  >
                    <Link
                      href={viewerHref("lesson", f.id)}
                      className="focus-ring group flex min-w-0 flex-1 items-center gap-3 rounded-sm"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink">
                        <FileText className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold group-hover:underline">
                          {f.title}
                        </span>
                        {f.size_bytes != null && (
                          <span className="block text-xs text-muted-foreground">
                            {formatBytes(f.size_bytes)}
                          </span>
                        )}
                      </span>
                    </Link>
                    {viewerKind(f.mime_type, f.storage_path) === "office" ? (
                      <OfficeActions
                        source="lesson"
                        id={f.id}
                        title={f.title}
                        hasPdf={Boolean(f.pdf_rendition_path)}
                        downloadUrl={signed.get(f.id) ?? "#"}
                        msUrl={msUrls.get(f.id)}
                      />
                    ) : (
                    <a
                      href={signed.get(f.id) ?? "#"}
                      aria-label={`Download ${f.title}`}
                      title="Download"
                      className="focus-ring flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                    )}
                  </li>
                ))}
                {plainLinks.map((l) => (
                  <li key={l.id} className="border-t border-border">
                    <a
                      href={l.url ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="focus-ring group flex items-center gap-3 px-6 py-3 text-sm hover:bg-muted/60 focus-visible:outline-offset-[-2px]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground-soft">
                        <ExternalLink className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold group-hover:underline">
                          {l.title}
                        </span>
                        {l.url && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {hostOf(l.url)}
                          </span>
                        )}
                      </span>
                    </a>
                  </li>
                ))}
                </ul>
              </CardContent>
            </Card>
          )}

          {(prev || next) && (
            <nav
              aria-label="Lessons"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
            >
              {prev ? (
                <Link
                  href={`/courses/${courseId}/lessons/${prev.id}`}
                  rel="prev"
                  className="focus-ring group flex min-h-16 items-center gap-3 rounded-[14px] border border-border/80 bg-card px-5 py-3.5 text-sm shadow-card transition-colors hover:border-primary/40 hover:bg-primary-soft"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0 text-primary-ink" />
                  <span className="min-w-0">
                    <span className="block text-xs text-muted-foreground">
                      Previous lesson
                    </span>
                    <span className="block truncate font-semibold">
                      {prev.title}
                    </span>
                  </span>
                </Link>
              ) : (
                <span className="max-sm:hidden" />
              )}
              {next && !access.get(next.id)?.locked && (
                <Link
                  href={`/courses/${courseId}/lessons/${next.id}`}
                  rel="next"
                  className="focus-ring group flex min-h-16 items-center justify-end gap-3 rounded-lg border border-border bg-card px-4 py-3 text-right text-sm transition-colors hover:border-primary/40 hover:bg-primary-soft"
                >
                  <span className="min-w-0">
                    <span className="block text-xs text-muted-foreground">
                      Next lesson
                    </span>
                    <span className="block truncate font-semibold">
                      {next.title}
                    </span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-primary-ink" />
                </Link>
              )}
            </nav>
          )}
        </div>

      </div>

      {student && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card/95 py-3 pr-24 pl-4 backdrop-blur sm:hidden print:hidden">
          {completeForm(undefined, true)}
        </div>
      )}
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
