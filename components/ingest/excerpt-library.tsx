"use client";

// Authoring-v2 · Phase 3 · Saved-excerpts library (P3.5).
// ---------------------------------------------------------------------------
// The Import tab's "Saved excerpts" section: list / add / edit / soft-delete a
// course's excerpts (course_excerpts, migration 013 — staff-only). These are
// authoring-side only: an instructor later drops one into a lesson as an
// attributed quote via the editor's ＋ menu (components/editor/excerpt-picker).
// Nothing here is student-visible.

import { useState, useTransition } from "react";
import { BookMarked, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  addExcerpt,
  updateExcerpt,
  deleteExcerpt,
  type Excerpt,
} from "@/lib/actions/excerpts";

export function ExcerptLibrary({
  courseId,
  initialExcerpts,
}: {
  courseId: string;
  initialExcerpts: Excerpt[];
}): React.ReactElement {
  const [excerpts, setExcerpts] = useState<Excerpt[]>(initialExcerpts);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleAdd(text: string, source: string): void {
    setError(null);
    startTransition(async () => {
      const res = await addExcerpt({ courseId, text, source: source || undefined });
      if (res.error || !res.excerpt) {
        setError(res.error ?? "Could not save the excerpt.");
        return;
      }
      setExcerpts((prev) => [res.excerpt!, ...prev]);
      setAdding(false);
    });
  }

  function handleUpdate(id: string, text: string, source: string): void {
    setError(null);
    startTransition(async () => {
      const res = await updateExcerpt({
        id,
        courseId,
        text,
        source: source || undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      setExcerpts((prev) =>
        prev.map((e) =>
          e.id === id ? { ...e, text, source: source || null } : e
        )
      );
      setEditingId(null);
    });
  }

  function handleDelete(id: string): void {
    setError(null);
    startTransition(async () => {
      const res = await deleteExcerpt({ id, courseId });
      if (res.error) {
        setError(res.error);
        return;
      }
      setExcerpts((prev) => prev.filter((e) => e.id !== id));
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookMarked className="h-4 w-4 text-muted-foreground" />
          <p className="text-sm font-semibold">Saved excerpts</p>
          <span className="text-xs text-muted-foreground">
            ({excerpts.length})
          </span>
        </div>
        {!adding && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setAdding(true);
              setEditingId(null);
            }}
          >
            <Plus className="h-4 w-4" /> Add an excerpt
          </Button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Short passages you want to reuse. Drop one into any lesson as an
        attributed quote from the editor&apos;s ＋ menu. Students never see this
        library — only the quotes you place.
      </p>

      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {adding && (
        <ExcerptForm
          pending={pending}
          onSave={handleAdd}
          onCancel={() => setAdding(false)}
        />
      )}

      {excerpts.length === 0 && !adding ? (
        <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
          No saved excerpts yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {excerpts.map((e) =>
            editingId === e.id ? (
              <li key={e.id}>
                <ExcerptForm
                  pending={pending}
                  initialText={e.text}
                  initialSource={e.source ?? ""}
                  onSave={(text, source) => handleUpdate(e.id, text, source)}
                  onCancel={() => setEditingId(null)}
                />
              </li>
            ) : (
              <li
                key={e.id}
                className="flex items-start justify-between gap-3 rounded-md border border-border p-3"
              >
                <div className="min-w-0">
                  <p className="whitespace-pre-wrap text-sm">{e.text}</p>
                  {e.source && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      — {e.source}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={pending}
                    aria-label="Edit excerpt"
                    onClick={() => {
                      setEditingId(e.id);
                      setAdding(false);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={pending}
                    aria-label="Delete excerpt"
                    onClick={() => handleDelete(e.id)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </li>
            )
          )}
        </ul>
      )}
    </div>
  );
}

function ExcerptForm({
  pending,
  initialText = "",
  initialSource = "",
  onSave,
  onCancel,
}: {
  pending: boolean;
  initialText?: string;
  initialSource?: string;
  onSave: (text: string, source: string) => void;
  onCancel: () => void;
}): React.ReactElement {
  const [text, setText] = useState(initialText);
  const [source, setSource] = useState(initialSource);

  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        onSave(text.trim(), source.trim());
      }}
    >
      <Textarea
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste or type the passage…"
        required
      />
      <Input
        value={source}
        onChange={(e) => setSource(e.target.value)}
        placeholder="Source (optional — e.g. Augustine, Confessions X.27)"
      />
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" disabled={pending || !text.trim()}>
          <Check className="h-4 w-4" /> Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          <X className="h-4 w-4" /> Cancel
        </Button>
      </div>
    </form>
  );
}
