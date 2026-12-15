"use client";

// Client boundary that dynamic-imports the LessonEditor with ssr:false. The
// editor is client-interactive (Lexical needs a DOM), so there is no value in
// server-rendering it; splitting it out keeps Lexical (~88 KB gz) off the
// initial payload of pages that only sometimes mount the composer. Consumers
// (the P2.7 composer, the dev harness) import THIS, not lesson-editor directly.
//
// Next 16: `next/dynamic` with `ssr:false` is only valid inside a Client
// Component — hence this wrapper.

import dynamic from "next/dynamic";
import type { LessonEditorProps } from "./lesson-editor";

const LessonEditor = dynamic(
  () => import("./lesson-editor").then((m) => m.LessonEditor),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-md border border-border p-4 text-sm text-muted-foreground">
        Loading editor…
      </div>
    ),
  }
);

export function LessonEditorDynamic(props: LessonEditorProps): React.ReactElement {
  return <LessonEditor {...props} />;
}
