// Component: quiz builder.
"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/confirm-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { QuizPasteImport } from "@/components/quiz-paste-import";
import {
  addQuestion,
  deleteQuestion,
  duplicateQuestion,
  reorderQuestions,
  updateQuestion,
} from "@/lib/actions/quizzes";
import { cn } from "@/lib/utils";

export type BuilderOption = { id: string; label: string; sortOrder: number };

export type BuilderQuestion = {
  id: string;
  prompt: string;
  kind: "multiple_choice" | "true_false";
  sortOrder: number;
  options: BuilderOption[];
  correctOptionId: string | null;
};

/** Local edit-form shape: `id` present = existing row, absent = new option. */
type EditOption = { id?: string; label: string };

export function QuizBuilder({
  courseId,
  quizId,
  questions,
}: {
  courseId: string;
  quizId: string;
  questions: BuilderQuestion[];
}): React.ReactElement {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addingNew, setAddingNew] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);

  function run(action: () => Promise<{ error?: string } | void>): void {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res && "error" in res && res.error) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  function moveQuestion(index: number, direction: -1 | 1): void {
    const target = index + direction;
    if (target < 0 || target >= questions.length) return;
    const orderedIds = questions.map((q) => q.id);
    [orderedIds[index], orderedIds[target]] = [
      orderedIds[target],
      orderedIds[index],
    ];
    run(() => reorderQuestions({ courseId, quizId, orderedIds }));
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {questions.map((q, i) => (
        <div key={q.id} className="rounded-lg border border-border p-4">
          {editingId === q.id ? (
            <QuestionEditForm
              courseId={courseId}
              quizId={quizId}
              question={q}
              pending={pending}
              onCancel={() => setEditingId(null)}
              onSave={(payload) =>
                run(async () => {
                  const res = await updateQuestion(payload);
                  if (!res.error) setEditingId(null);
                  return res;
                })
              }
            />
          ) : (
            <>
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium">
                  {i + 1}. {q.prompt}
                </p>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={pending || i === 0}
                    onClick={() => moveQuestion(i, -1)}
                    aria-label="Move question up"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={pending || i === questions.length - 1}
                    onClick={() => moveQuestion(i, 1)}
                    aria-label="Move question down"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={pending}
                    onClick={() =>
                      run(() =>
                        duplicateQuestion({
                          courseId,
                          quizId,
                          questionId: q.id,
                        })
                      )
                    }
                    aria-label="Duplicate question"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => setEditingId(q.id)}
                    aria-label="Edit question"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <form action={deleteQuestion}>
                    <input type="hidden" name="courseId" value={courseId} />
                    <input type="hidden" name="questionId" value={q.id} />
                    <ConfirmButton
                      size="icon"
                      variant="ghost"
                      message="Remove this question? An admin can restore it — nothing is ever lost."
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </ConfirmButton>
                  </form>
                </div>
              </div>
              <ul className="mt-2 flex flex-col gap-1">
                {[...q.options]
                  .sort((a, b) => a.sortOrder - b.sortOrder)
                  .map((o) => {
                    const correct = q.correctOptionId === o.id;
                    return (
                      <li
                        key={o.id}
                        className={cn(
                          "flex items-center gap-2 rounded px-2 py-1 text-sm",
                          correct
                            ? "bg-success/10 font-medium text-success"
                            : "text-muted-foreground"
                        )}
                      >
                        {correct && <CheckCircle2 className="h-3.5 w-3.5" />}
                        {o.label}
                      </li>
                    );
                  })}
              </ul>
            </>
          )}
        </div>
      ))}

      <div className="rounded-lg border border-dashed border-border p-4">
        {addingNew ? (
          <NewQuestionForm
            courseId={courseId}
            quizId={quizId}
            pending={pending}
            onCancel={() => setAddingNew(false)}
            onAdded={() => {
              setAddingNew(false);
              router.refresh();
            }}
            setError={setError}
            startTransition={startTransition}
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setAddingNew(true)}
            >
              <Plus className="h-4 w-4" /> Add a question
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPasteOpen((v) => !v)}
            >
              Paste in questions
            </Button>
          </div>
        )}
      </div>

      {pasteOpen && (
        <QuizPasteImport
          courseId={courseId}
          quizId={quizId}
          onDone={() => {
            setPasteOpen(false);
            router.refresh();
          }}
          onClose={() => setPasteOpen(false)}
        />
      )}
    </div>
  );
}

function QuestionEditForm({
  courseId,
  quizId,
  question,
  pending,
  onCancel,
  onSave,
}: {
  courseId: string;
  quizId: string;
  question: BuilderQuestion;
  pending: boolean;
  onCancel: () => void;
  onSave: (payload: {
    courseId: string;
    quizId: string;
    questionId: string;
    prompt: string;
    options: EditOption[];
    correctIndex: number;
  }) => void;
}): React.ReactElement {
  const sorted = [...question.options].sort(
    (a, b) => a.sortOrder - b.sortOrder
  );
  const [prompt, setPrompt] = useState(question.prompt);
  const [options, setOptions] = useState<EditOption[]>(
    sorted.map((o) => ({ id: o.id, label: o.label }))
  );
  const [correctIndex, setCorrectIndex] = useState(
    sorted.findIndex((o) => o.id === question.correctOptionId)
  );

  const isTf = question.kind === "true_false";

  function updateLabel(index: number, label: string): void {
    setOptions((prev) => prev.map((o, i) => (i === index ? { ...o, label } : o)));
  }

  function removeOption(index: number): void {
    setOptions((prev) => prev.filter((_, i) => i !== index));
    setCorrectIndex((prev) => {
      if (prev === index) return -1;
      if (prev > index) return prev - 1;
      return prev;
    });
  }

  function addOption(): void {
    setOptions((prev) => [...prev, { label: "" }]);
  }

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault();
    if (correctIndex < 0 || correctIndex >= options.length) return;
    onSave({
      courseId,
      quizId,
      questionId: question.id,
      prompt,
      options,
      correctIndex,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-prompt-${question.id}`}>Question</Label>
        <Textarea
          id={`edit-prompt-${question.id}`}
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          required
        />
      </div>

      <div className="flex flex-col gap-2">
        <Label>Options — select the correct one</Label>
        {options.map((o, i) => (
          <div key={o.id ?? `new-${i}`} className="flex items-center gap-2">
            <input
              type="radio"
              name={`edit-correct-${question.id}`}
              checked={correctIndex === i}
              onChange={() => setCorrectIndex(i)}
              required
              className="accent-[var(--primary)]"
              aria-label={`Option ${i + 1} is correct`}
            />
            <Input
              value={o.label}
              onChange={(e) => updateLabel(i, e.target.value)}
              disabled={isTf}
              required
            />
            {!isTf && options.length > 2 && (
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => removeOption(i)}
                aria-label="Remove option"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        ))}
        {!isTf && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="self-start"
            onClick={addOption}
          >
            <Plus className="h-4 w-4" /> Add option
          </Button>
        )}
      </div>

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save question"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function NewQuestionForm({
  courseId,
  quizId,
  pending,
  onCancel,
  onAdded,
  setError,
  startTransition,
}: {
  courseId: string;
  quizId: string;
  pending: boolean;
  onCancel: () => void;
  onAdded: () => void;
  setError: (msg: string | null) => void;
  startTransition: React.TransitionStartFunction;
}): React.ReactElement {
  const [kind, setKind] = useState<"multiple_choice" | "true_false">(
    "multiple_choice"
  );
  const [prompt, setPrompt] = useState("");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [correctIndex, setCorrectIndex] = useState(-1);

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault();
    setError(null);
    const fd = new FormData();
    fd.set("courseId", courseId);
    fd.set("quizId", quizId);
    fd.set("kind", kind);
    fd.set("prompt", prompt);
    fd.set("correctIndex", String(correctIndex));
    if (kind === "multiple_choice") {
      for (const o of options) if (o.trim()) fd.append("options", o);
    }
    startTransition(async () => {
      const res = await addQuestion(null, fd);
      if (res?.error) {
        setError(res.error);
        return;
      }
      onAdded();
    });
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <p className="text-sm font-semibold">Add a question</p>
      <div className="flex gap-2">
        {(
          [
            ["multiple_choice", "Multiple choice"],
            ["true_false", "True / False"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            onClick={() => {
              setKind(value);
              setCorrectIndex(-1);
            }}
            className={cn(
              "rounded-md border px-3 py-1.5 text-sm font-medium",
              kind === value
                ? "border-primary bg-secondary text-secondary-foreground"
                : "border-border text-muted-foreground hover:bg-muted"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-prompt">Question</Label>
        <Textarea
          id="new-prompt"
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          required
        />
      </div>

      {kind === "multiple_choice" ? (
        <div className="flex flex-col gap-2">
          <Label>Options — select the correct one</Label>
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="radio"
                name="new-correct"
                checked={correctIndex === i}
                onChange={() => setCorrectIndex(i)}
                required
                className="accent-[var(--primary)]"
                aria-label={`Option ${i + 1} is correct`}
              />
              <Input
                value={o}
                onChange={(e) =>
                  setOptions((prev) =>
                    prev.map((v, j) => (j === i ? e.target.value : v))
                  )
                }
                placeholder={`Option ${i + 1}`}
                required
              />
              {options.length > 2 && i === options.length - 1 && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  onClick={() => setOptions((prev) => prev.slice(0, -1))}
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
          ))}
          {options.length < 6 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={() => setOptions((prev) => [...prev, ""])}
            >
              <Plus className="h-4 w-4" /> Add option
            </Button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Label>Correct answer</Label>
          <div className="flex gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="new-correct"
                checked={correctIndex === 0}
                onChange={() => setCorrectIndex(0)}
                required
                className="accent-[var(--primary)]"
              />
              True
            </label>
            <label className="flex items-center gap-2">
              <input
                type="radio"
                name="new-correct"
                checked={correctIndex === 1}
                onChange={() => setCorrectIndex(1)}
                className="accent-[var(--primary)]"
              />
              False
            </label>
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add question"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
