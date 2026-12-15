// Component: discussion reply form.
"use client";

import { useState } from "react";
import { AuthForm } from "@/components/auth-form";
import { RichTextEditor } from "@/components/rich-text/rich-text-editor";
import { createReply } from "@/lib/actions/discussions";
import type { FormState } from "@/lib/actions/auth";

/**
 * Reply form with the shared rich-text editor. The editor is not a native form field, so React's
 * automatic form reset can't clear it: remount it (new key) after a successful post.
 */
export function DiscussionReplyForm({
  courseId,
  threadId,
  parentReplyId,
  minHeightClass = "min-h-24",
}: {
  courseId: string;
  threadId: string;
  parentReplyId?: string;
  minHeightClass?: string;
}): React.ReactElement {
  const [resetKey, setResetKey] = useState(0);

  async function action(prev: FormState, formData: FormData): Promise<FormState> {
    const result = await createReply(prev, formData);
    if (!result) setResetKey((k) => k + 1);
    return result;
  }

  return (
    <AuthForm action={action} submitLabel="Post reply">
      <input type="hidden" name="courseId" value={courseId} />
      <input type="hidden" name="threadId" value={threadId} />
      {parentReplyId && <input type="hidden" name="parentReplyId" value={parentReplyId} />}
      <RichTextEditor
        key={resetKey}
        name="bodyJson"
        ariaLabel={parentReplyId ? "Your reply to this comment" : "Your reply"}
        placeholder="Write a reply…"
        namespace="lms-discussion"
        minHeightClass={minHeightClass}
      />
    </AuthForm>
  );
}
