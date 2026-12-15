"use client";

// Callout block (P2.5). Variant select (note/tip/warning) + inline body. The
// wrapper styling mirrors CALLOUT_STYLES in components/markdown.tsx so the
// author sees a faithful approximation of the student render.

import { InlineEditor } from "@/components/editor/inline-editor";
import {
  BookOpen,
  Heart,
  Info,
  Lightbulb,
  Megaphone,
  PencilLine,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type { Block } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";
import { selectClass } from "@/components/editor/types";
import { cn } from "@/lib/utils";

type CalloutBlock = Extract<Block, { type: "callout" }>;

const VARIANTS: Record<string, { wrap: string; icon: LucideIcon; label: string }> = {
  note: {
    wrap: "border-primary/30 bg-secondary/50",
    icon: Info,
    label: "Note",
  },
  tip: { wrap: "border-success/40 bg-success/10", icon: Lightbulb, label: "Tip" },
  attention: {
    wrap: "border-amber-400/60 bg-amber-500/10",
    icon: Megaphone,
    label: "Attention",
  },
  warning: {
    wrap: "border-destructive/40 bg-destructive/10",
    icon: TriangleAlert,
    label: "Warning",
  },
  // Design-pass variants — mirror CALLOUT_STYLES in components/markdown.tsx.
  scripture: {
    wrap: "border-primary/40 bg-primary/5",
    icon: BookOpen,
    label: "Scripture",
  },
  prayer: {
    wrap: "border-primary/30 bg-secondary/50",
    icon: Heart,
    label: "Prayer",
  },
  activity: {
    wrap: "border-amber-400/60 bg-amber-500/10",
    icon: PencilLine,
    label: "Activity",
  },
};

export function CalloutBlock({
  block,
  onChange,
  ctx,
}: BlockEditorProps<CalloutBlock>): React.ReactElement {
  const style = VARIANTS[block.variant] ?? VARIANTS.note;
  const Icon = style.icon;
  return (
    <div className={cn("flex gap-3 rounded-lg border p-3", style.wrap)}>
      <Icon aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="min-w-0 flex-1">
        <select
          aria-label="Callout type"
          value={block.variant}
          onChange={(e) => onChange({ ...block, variant: e.target.value })}
          className={cn(selectClass, "mb-2")}
        >
          <option value="note">Note</option>
          <option value="tip">Tip</option>
          <option value="attention">Attention</option>
          <option value="warning">Warning</option>
          <option value="scripture">Scripture</option>
          <option value="prayer">Prayer</option>
          <option value="activity">Activity</option>
        </select>
        <InlineEditor
          value={block.md}
          onChange={(md) => onChange({ ...block, md })}
          onDropped={ctx.onDropped}
          placeholder="Callout text…"
          className="text-sm text-foreground"
        />
      </div>
    </div>
  );
}
