// Component: quiz paste import.
"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { addQuestionsBatch } from "@/lib/actions/quizzes";
import { canInclude, parseQuizText, type ParsedQuestion } from "@/lib/quiz-paste-parser";
import { cn } from "@/lib/utils";

const SAMPLE_PASTE = `1. Which of these is the FIRST step of inductive Bible study?
a) Application
b) Interpretation
c) *Observation
d) Meditation

2. "Exegesis" means reading meaning INTO the text. (True/False)
Answer: False

3. Which genre uses the most figurative language?
a) Epistles
b) Historical narrative
c) Law
d) Poetry and prophecy
Answer: D`;

export function QuizPasteImport({
  courseId,
  quizId,
  onDone,
  onClose,
}: {
  courseId: string;
  quizId: string;
  onDone: () => void;
  onClose: () => void;
}): React.ReactElement {
  const [text, setText] = useState("");
  const [parsed, setParsed] = useState<ParsedQuestion[] | null>(null);
  const [included, setIncluded] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleParse(): void {
    const rows = parseQuizText(text);
    setParsed(rows);
    setIncluded(
      rows.map((r) => canInclude(r) && r.confidence === "high")
    );
    setError(null);
  }

  function handleImport(): void {
    if (!parsed) return;
    const selected = parsed.filter((_, i) => included[i]).filter(canInclude);
    if (selected.length === 0) {
      setError("Nothing selected to add");
      return;
    }
    setError(null);
    startTransition(async () => {
      const res = await addQuestionsBatch({
        courseId,
        quizId,
        questions: selected.map((q) => ({
          prompt: q.prompt,
          kind: q.kind,
          options: q.options,
          correctIndex: q.correctIndex,
        })),
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      onDone();
    });
  }

  return (
    <div className="rounded-lg border border-dashed border-border p-4">
      <p className="text-sm font-semibold">Paste your questions</p>
      <p className="mt-1 mb-3 text-xs text-muted-foreground">
        Copy questions straight from Word or Google Docs. Number each
        question, list choices as a) b) c) d), and mark the right one with a{" "}
        <code className="rounded bg-muted px-1">*</code> or an{" "}
        <code className="rounded bg-muted px-1">Answer: C</code> line.
        True/False works too.
      </p>
      <Textarea
        rows={7}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={"1. Your first question…\na) choice\nb) *correct choice\n…"}
        className="mb-3"
      />
      <div className="mb-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={handleParse}>
          Read my questions
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setText(SAMPLE_PASTE)}
        >
          Use sample text
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>

      {error && (
        <p className="mb-3 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {parsed && parsed.length === 0 && (
        <p className="text-sm text-amber-700">
          We couldn&apos;t find any questions in that text — make sure each
          question is numbered with its choices under it, separated by blank
          lines.
        </p>
      )}

      {parsed && parsed.length > 0 && (
        <div className="flex flex-col gap-3">
          <p className="text-sm">
            <b>
              We found {parsed.length} question{parsed.length > 1 ? "s" : ""}.
            </b>{" "}
            Check the answers, then add the ones you want:
          </p>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th className="w-8 py-1"></th>
                  <th className="py-1">Question</th>
                  <th className="py-1">Correct answer</th>
                </tr>
              </thead>
              <tbody>
                {parsed.map((q, i) => {
                  const includable = canInclude(q);
                  return (
                    <tr key={i} className="border-b border-border/60">
                      <td className="py-2 align-top">
                        <input
                          type="checkbox"
                          checked={included[i] ?? false}
                          disabled={!includable}
                          onChange={(e) =>
                            setIncluded((prev) =>
                              prev.map((v, j) =>
                                j === i ? e.target.checked : v
                              )
                            )
                          }
                          aria-label={`Include question ${i + 1}`}
                        />
                      </td>
                      <td className="py-2 align-top pr-4">
                        {q.prompt}
                        <br />
                        <span className="text-xs text-muted-foreground">
                          {q.kind === "true_false"
                            ? "True / False"
                            : `${q.options.length} choices`}
                        </span>
                      </td>
                      <td className="py-2 align-top">
                        {q.correctIndex >= 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium text-success">
                            ✓ {q.options[q.correctIndex]}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                              "bg-amber-100 text-amber-800"
                            )}
                          >
                            check this one
                          </span>
                        )}
                        {q.reasons.length > 0 && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {q.reasons.join("; ")}
                          </p>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Button
            type="button"
            className="self-start"
            disabled={pending}
            onClick={handleImport}
          >
            {pending
              ? "Adding…"
              : `Add ${included.filter(Boolean).length} question${
                  included.filter(Boolean).length === 1 ? "" : "s"
                } to this quiz`}
          </Button>
        </div>
      )}
    </div>
  );
}
