"use client";

// Authoring-v2 · shared editor context (P2.4/P2.5).
// ---------------------------------------------------------------------------
// Threaded from LessonEditor down to every block editor. All fields optional so
// the editor mounts in contexts that lack a real lesson (the dev harness) —
// blocks degrade gracefully (image upload disabled, youtube title autofill
// skipped) rather than crash.

import type { Block } from "@/lib/editor/blocks";

export interface EditorCtx {
  /** Course the lesson belongs to — enables youtube title autofill (needs a
   *  course-instructor gate) and scopes image uploads. */
  courseId?: string;
  /** Lesson the content belongs to — scopes image upload Storage paths. */
  lessonId?: string;
  /** Reports formats markdown can't carry (underline/strikethrough/code) up to
   *  the shell so the loss is visible, never silent. */
  onDropped?: (formats: string[]) => void;
  /** Maps a `storage://<path>` ref to a ready signed URL for image previews.
   *  Supplied by the page (server-side); the editor never fetches Storage. */
  resolveStorageImage?: (path: string) => string | null | undefined;
}

/** Every block editor takes the same shape: its block, a setter, and context. */
export interface BlockEditorProps<B extends Block = Block> {
  block: B;
  onChange: (next: B) => void;
  ctx: EditorCtx;
}

/** Shared styling for the native <select> controls (no shadcn Select exists). */
export const selectClass =
  "h-8 rounded-md border border-input bg-card px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring";
