// Page for `/courses/[courseId]/discussions/[threadId]`.
import { notFound } from "next/navigation";
import { Pin, Trash2 } from "lucide-react";
import { DiscussionReplyForm } from "@/components/discussion-reply-form";
import { RichTextView } from "@/components/rich-text/rich-text-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  deleteReply,
  deleteThread,
  togglePinThread,
} from "@/lib/actions/discussions";
import { isStaff, requireApproved, viewingAsStudent } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import type { Database } from "@/lib/supabase/types";

export const metadata = { title: "Discussion" };

type Reply = Database["lectern"]["Tables"]["discussion_replies"]["Row"] & {
  profiles: { full_name: string } | null;
};

export default async function ThreadPage({
  params,
}: {
  params: Promise<{ courseId: string; threadId: string }>;
}): Promise<React.ReactElement> {
  const { courseId, threadId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const [{ data: thread }, { data: replies }] = await Promise.all([
    supabase
      .from("discussion_threads")
      .select("*, profiles:member_directory!discussion_threads_author_id_fkey(full_name)")
      .eq("id", threadId)
      .eq("course_id", courseId)
      .maybeSingle(),
    supabase
      .from("discussion_replies")
      .select("*, profiles:member_directory!discussion_replies_author_id_fkey(full_name)")
      .eq("thread_id", threadId)
      .order("created_at"),
  ]);
  if (!thread) notFound();

  const staff = isStaff(profile) && !(await viewingAsStudent());
  const canModerateThread = staff || thread.author_id === profile.id;
  const topLevel = (replies ?? []).filter((r) => !r.parent_reply_id);
  const childrenOf = (id: string): Reply[] =>
    ((replies ?? []) as Reply[]).filter((r) => r.parent_reply_id === id);

  function ReplyCard({
    reply,
    nested,
  }: {
    reply: Reply;
    nested: boolean;
  }): React.ReactElement {
    const canDelete = staff || reply.author_id === profile.id;
    return (
      <div
        className={
          nested
            ? "ml-8 rounded-lg border border-border p-4"
            : "rounded-lg border border-border p-4"
        }
      >
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium">
            {reply.profiles?.full_name}{" "}
            <span className="font-normal text-muted-foreground">
              · {formatDateTime(reply.created_at)}
            </span>
          </p>
          {canDelete && (
            <form action={deleteReply}>
              <input type="hidden" name="courseId" value={courseId} />
              <input type="hidden" name="threadId" value={threadId} />
              <input type="hidden" name="replyId" value={reply.id} />
              <ConfirmButton
                size="icon"
                variant="ghost"
                message="Delete this reply?"
              >
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </ConfirmButton>
            </form>
          )}
        </div>
        <div className="mt-1">
          <RichTextView json={reply.body_json} fallback={reply.body_md} />
        </div>
        {!nested && (
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-primary">
              Reply
            </summary>
            <div className="mt-2">
              <DiscussionReplyForm
                courseId={courseId}
                threadId={threadId}
                parentReplyId={reply.id}
                minHeightClass="min-h-20"
              />
            </div>
          </details>
        )}
        {childrenOf(reply.id).map((child) => (
          <div key={child.id} className="mt-3">
            <ReplyCard reply={child} nested />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2">
              {thread.pinned && <Pin className="h-4 w-4 text-primary" />}
              {thread.title}
            </CardTitle>
            <div className="flex items-center gap-2">
              {staff && (
                <form action={togglePinThread}>
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="threadId" value={threadId} />
                  <input
                    type="hidden"
                    name="pinned"
                    value={thread.pinned ? "false" : "true"}
                  />
                  <Button size="sm" variant="outline" type="submit">
                    <Pin className="h-4 w-4" />
                    {thread.pinned ? "Unpin" : "Pin"}
                  </Button>
                </form>
              )}
              {canModerateThread && (
                <form action={deleteThread}>
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="threadId" value={threadId} />
                  <ConfirmButton
                    size="sm"
                    variant="ghost"
                    message="Delete this thread and all of its replies?"
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </ConfirmButton>
                </form>
              )}
            </div>
          </div>
          <p className="text-sm text-muted-foreground">
            <Badge variant="secondary" className="mr-2">
              {thread.profiles?.full_name}
            </Badge>
            {formatDateTime(thread.created_at)}
          </p>
        </CardHeader>
        <CardContent>
          <RichTextView json={thread.body_json} fallback={thread.body_md} />
        </CardContent>
      </Card>

      {topLevel.map((reply) => (
        <ReplyCard key={reply.id} reply={reply as Reply} nested={false} />
      ))}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a reply</CardTitle>
        </CardHeader>
        <CardContent>
          <DiscussionReplyForm courseId={courseId} threadId={threadId} />
        </CardContent>
      </Card>
    </div>
  );
}
