"use client";

// Quizlet block authoring (P2.6). Author 1–3 in-lesson knowledge-check
// questions: prompt, 2–6 options, a correct radio, optional explanation. Maps
// EXACTLY to the `quizlet` Block (lib/editor serializes it to the `:::quizlet`
// DSL). This NEVER touches quiz tables or the submit RPC — locked decision 4:
// ungraded, answers never persisted. The prominent badge makes that explicit.

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Block, Quizlet } from "@/lib/editor/blocks";
import type { BlockEditorProps } from "@/components/editor/types";

type QuizletBlock = Extract<Block, { type: "quizlet" }>;
const MAX_QUESTIONS = 3;
const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;

export function QuizletBlock({
  block,
  onChange,
}: BlockEditorProps<QuizletBlock>): React.ReactElement {
  const setQ = (i: number, q: Quizlet) => {
    const questions = [...block.questions];
    questions[i] = q;
    onChange({ ...block, questions });
  };
  const addQ = () =>
    onChange({
      ...block,
      questions: [
        ...block.questions,
        { prompt: "", options: ["", ""], correct: 0 },
      ],
    });
  const removeQ = (i: number) =>
    onChange({ ...block, questions: block.questions.filter((_, j) => j !== i) });

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-primary/20 bg-secondary/40 p-3">
      <span className="w-fit rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-primary">
        Ungraded knowledge check · answers never recorded
      </span>

      {block.questions.map((q, i) => (
        <QuestionEditor
          key={i}
          index={i}
          q={q}
          onChange={(next) => setQ(i, next)}
          onRemove={() => removeQ(i)}
          canRemove={block.questions.length > 1}
        />
      ))}

      {block.questions.length < MAX_QUESTIONS && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={addQ}
          className="w-fit text-muted-foreground"
        >
          <Plus className="h-3.5 w-3.5" /> Add question
        </Button>
      )}
    </div>
  );
}

function QuestionEditor({
  index,
  q,
  onChange,
  onRemove,
  canRemove,
}: {
  index: number;
  q: Quizlet;
  onChange: (q: Quizlet) => void;
  onRemove: () => void;
  canRemove: boolean;
}): React.ReactElement {
  const setOption = (oi: number, text: string) => {
    const options = [...q.options];
    options[oi] = text;
    onChange({ ...q, options });
  };
  const addOption = () => onChange({ ...q, options: [...q.options, ""] });
  const removeOption = (oi: number) => {
    const options = q.options.filter((_, j) => j !== oi);
    // keep `correct` pointing at the same answer (or clamp into range)
    let correct = q.correct;
    if (oi === q.correct) correct = 0;
    else if (oi < q.correct) correct = q.correct - 1;
    onChange({ ...q, options, correct });
  };

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-muted-foreground">
          Q{index + 1}
        </span>
        <Input
          value={q.prompt}
          onChange={(e) => onChange({ ...q, prompt: e.target.value })}
          placeholder="Question prompt"
          className="h-8 flex-1 font-medium"
        />
        {canRemove && (
          <button
            type="button"
            aria-label="Remove question"
            onClick={onRemove}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="sr-only">Answer options (select the correct one)</legend>
        {q.options.map((opt, oi) => (
          <div key={oi} className="flex items-center gap-2">
            <input
              type="radio"
              name={`correct-${index}-${quizletUid(q)}`}
              checked={q.correct === oi}
              onChange={() => onChange({ ...q, correct: oi })}
              aria-label={`Mark option ${oi + 1} correct`}
              className="accent-success"
            />
            <Input
              value={opt}
              onChange={(e) => setOption(oi, e.target.value)}
              placeholder={`Option ${oi + 1}`}
              className="h-8 flex-1 text-sm"
            />
            {q.options.length > MIN_OPTIONS && (
              <button
                type="button"
                aria-label="Remove option"
                onClick={() => removeOption(oi)}
                className="text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ))}
        {q.options.length < MAX_OPTIONS && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={addOption}
            className="w-fit text-muted-foreground"
          >
            <Plus className="h-3.5 w-3.5" /> Add option
          </Button>
        )}
      </fieldset>

      <Input
        value={q.explain ?? ""}
        onChange={(e) => onChange({ ...q, explain: e.target.value })}
        placeholder="Explanation shown after answering (optional)"
        className="h-8 text-sm italic"
      />
    </div>
  );
}

// Stable-ish radio-group name so two quizlet questions don't share a name. Uses
// the question's identity via a WeakMap-free cheap hash of its option strings;
// index is already part of the name, this just disambiguates re-orders.
function quizletUid(q: Quizlet): string {
  return String(q.options.length) + (q.prompt.length % 97);
}
