// Page for `/courses/[courseId]/manage/lessons/[lessonId]`.
import { notFound } from "next/navigation";
import { ExternalLink, FileText, Trash2 } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { ConfirmButton } from "@/components/confirm-button";
import { MaterialUpload } from "@/components/file-upload";
import { ClassVideoNotes } from "@/components/class-video-notes";
import { LessonComposer } from "@/components/lesson-composer";
import { LinkTitleAutofill } from "@/components/link-title-autofill";
import { Card, CardContent } from "@/components/ui/card";
import {
  addLinkAttachment,
  deleteAttachment,
  deleteLesson,
  updateLessonSession,
} from "@/lib/actions/lessons";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { isoToEtLocal } from "@/lib/sessions";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { isCaptionsConfigured } from "@/lib/video/captions";

export const metadata = { title: "Edit lesson" };

// The composer's "Polish layout" action (design pass) and the class-video
// "study notes" card (condense pass) run from this page — one chunk per call,
// but a chunk can be minutes of model time. Same ceiling as the import page.
export const maxDuration = 300;

const SIGNED_URL_TTL_SECONDS = 3600;

export default async function EditLessonPage({
  params,
}: {
  params: Promise<{ courseId: string; lessonId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, lessonId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const [{ data: lesson }, { data: attachments }] = await Promise.all([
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
      .order("created_at"),
  ]);
  if (!lesson) notFound();

  // Pre-resolve every `storage://<path>` image ref in the lesson body to a
  // signed URL server-side (the editor/renderer never fetch Storage
  // themselves — the signed-URL pattern from manage/assignments/[id]/page.tsx).
  const storagePaths = Array.from(
    new Set(
      [...lesson.content_md.matchAll(/storage:\/\/([^)\s]+)/g)].map((m) => m[1])
    )
  );
  const storageImageMap: Record<string, string> = {};
  for (const path of storagePaths) {
    const { data } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (data) storageImageMap[path] = data.signedUrl;
  }

  return (
    <div className="flex flex-col gap-6">
      <LessonComposer
        courseId={courseId}
        lessonId={lessonId}
        initialTitle={lesson.title}
        initialSectionTitle={lesson.section_title}
        initialContentMd={lesson.content_md}
        initialPublishedAt={lesson.published_at}
        storageImageMap={storageImageMap}
      >
        {/* Files rail — mockup-v2's "Files for this lesson" card, slotted
            into LessonComposer's right column beside the editor. */}
        <div className="rounded-lg border border-border p-4">
          <p className="text-sm font-semibold">Files for this lesson</p>
          <p className="mb-3 text-xs text-muted-foreground">
            Handouts students can download. Photos &amp; videos go straight
            in the lesson body (use the ＋ menu in the editor).
          </p>
          {(attachments ?? []).length > 0 && (
            <ul className="mb-3 flex flex-col gap-2">
              {(attachments ?? []).map((a) => (
                <li
                  key={a.id}
                  className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-sm"
                >
                  {a.kind === "file" ? (
                    <FileText className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <ExternalLink className="h-4 w-4 shrink-0 text-primary" />
                  )}
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  <form action={deleteAttachment}>
                    <input type="hidden" name="courseId" value={courseId} />
                    <input type="hidden" name="attachmentId" value={a.id} />
                    <ConfirmButton
                      size="icon"
                      variant="ghost"
                      message={`Remove “${a.title}” from this lesson?`}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </ConfirmButton>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-col gap-4">
            <div>
              <p className="mb-2 text-xs font-medium">Upload a file</p>
              <MaterialUpload courseId={courseId} lessonId={lessonId} />
              <p className="mt-1 text-xs text-muted-foreground">Up to 50 MB.</p>
            </div>
            <div>
              <p className="mb-2 text-xs font-medium">
                Add a link (YouTube embeds automatically)
              </p>
              <AuthForm action={addLinkAttachment} submitLabel="Add link">
                <input type="hidden" name="courseId" value={courseId} />
                <input type="hidden" name="lessonId" value={lessonId} />
                <LinkTitleAutofill courseId={courseId} />
              </AuthForm>
            </div>
          </div>
        </div>
      </LessonComposer>

      <Card>
        <CardContent className="p-4">
          <p className="text-sm font-semibold">Live class &amp; recording</p>
          <p className="mb-3 text-xs text-muted-foreground">
            Classes are recorded and uploaded for online viewing. If you add a live link, students see
            a Join button from 30 minutes before to 3 hours after the start
            time, then the recording once you paste its link.
          </p>
          <AuthForm action={updateLessonSession} submitLabel="Save class details">
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="lessonId" value={lessonId} />
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="liveAt">Class date/time (Eastern Time)</Label>
              <Input
                id="liveAt"
                name="liveAt"
                type="datetime-local"
                defaultValue={isoToEtLocal(lesson.live_at)}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="liveUrl">Live class link</Label>
              <Input
                id="liveUrl"
                name="liveUrl"
                type="url"
                placeholder="https://www.youtube.com/live/…"
                defaultValue={lesson.live_url ?? ""}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="recordingUrl">Recording link</Label>
              <Input
                id="recordingUrl"
                name="recordingUrl"
                type="url"
                placeholder="https://youtu.be/…"
                defaultValue={lesson.recording_url ?? ""}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="streamVideoId">Stream video ID</Label>
              <Input
                id="streamVideoId"
                name="streamVideoId"
                placeholder="optional"
                defaultValue={lesson.stream_video_uid ?? ""}
              />
              <p className="text-xs text-muted-foreground">
                Leave the recording link in place as a backup.
              </p>
            </div>
          </AuthForm>
        </CardContent>
      </Card>

      {lesson.stream_video_uid && (
        <Card>
          <CardContent className="p-4">
            <p className="text-sm font-semibold">Study notes from the class video</p>
            <div className="mt-2">
              <ClassVideoNotes
                courseId={courseId}
                lessonId={lessonId}
                configured={isCaptionsConfigured()}
                hasContent={lesson.content_md.trim().length > 0}
                published={Boolean(lesson.published_at)}
              />
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="border-destructive/30">
        <CardContent className="flex items-center justify-between p-4">
          <p className="text-sm text-muted-foreground">
            Deleting a lesson hides it and its attachments from everyone — an
            admin can restore it, nothing is ever lost.
          </p>
          <form action={deleteLesson}>
            <input type="hidden" name="courseId" value={courseId} />
            <input type="hidden" name="lessonId" value={lessonId} />
            <ConfirmButton message="Delete this lesson?">
              Delete lesson
            </ConfirmButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
