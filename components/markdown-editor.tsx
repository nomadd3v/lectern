// Component: markdown editor.
"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/**
 * Markdown textarea with a Write/Preview toggle. Plain form field (name=...)
 * so it composes with server-action forms without extra wiring.
 */
export function MarkdownEditor({
  name,
  defaultValue = "",
  rows = 12,
  placeholder,
}: {
  name: string;
  defaultValue?: string;
  rows?: number;
  placeholder?: string;
}): React.ReactElement {
  const [value, setValue] = useState(defaultValue);
  const [tab, setTab] = useState<"write" | "preview">("write");

  return (
    <div className="rounded-md border border-input">
      <div className="flex gap-1 border-b border-border bg-muted/50 px-2 py-1">
        {(["write", "preview"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={cn(
              "rounded px-3 py-1 text-xs font-medium capitalize",
              tab === t ? "bg-card shadow-sm" : "text-muted-foreground"
            )}
          >
            {t}
          </button>
        ))}
        <span className="ml-auto self-center text-xs text-muted-foreground">
          Markdown supported
        </span>
      </div>
      {tab === "write" ? (
        <Textarea
          name={name}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          rows={rows}
          placeholder={placeholder}
          className="rounded-none border-0 shadow-none focus-visible:outline-0"
        />
      ) : (
        <div className="prose-lms min-h-24 px-3 py-2 text-sm">
          {/* keep the field value in the form while previewing */}
          <input type="hidden" name={name} value={value} />
          {value.trim() ? (
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeSanitize]}
            >
              {value}
            </ReactMarkdown>
          ) : (
            <p className="text-muted-foreground">Nothing to preview.</p>
          )}
        </div>
      )}
    </div>
  );
}
