"use client";

// AI-assist review surfaces.
// ---------------------------------------------------------------------------
// Launched from a reading/quiz review card. Two review-gated draft flows, both
// through getProvider() (SIMULATED until a live provider is configured) and both badged "Simulated AI"
// when so:
//   • Draft quizlets (readings) → editable quizlet review → a NEW draft lesson
//     "Knowledge check: <title>" whose content_md serializes the accepted
//     quizlets (ungraded, locked decision 4).
//   • Draft graded questions (readings + quizzes) → editable question review →
//     acceptQuiz, the SAME secure quiz path (quiz_questions/quiz_options/
//     staff-only quiz_answers). Flagged rows link to the quiz builder.
// Nothing is created until the instructor confirms (locked decision 6).

import { useState, useTransition } from "react";
import Link from "next/link";
import { Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  draftQuizlets,
  draftGradedQuestions,
  createQuizletLesson,
  draftWorksheet,
  acceptWorksheet,
} from "@/lib/actions/ingest-assist";
import { acceptQuiz } from "@/lib/actions/ingest-accept";
import type { ClassifiedItem } from "@/lib/actions/ingest";
import type { Worksheet } from "@/lib/curriculum/worksheet";
import type { Quizlet } from "@/lib/editor/blocks";
import type { ParsedQuestion } from "@/lib/quiz-paste-parser";
import type { DocumentKind } from "@/lib/ai/provider";
import { MODEL_INPUT_CHARS, readFraction } from "@/lib/ai/limits";

function SimulatedBadge({ simulated }: { simulated: boolean }): React.ReactElement | null {
  if (!simulated) return null;
  return (
    <Badge variant="warning" className="gap-1">
      <Sparkles className="h-3 w-3" />
      Simulated AI — deterministic preview
    </Badge>
  );
}

export function AssistPanel({
  courseId,
  item,
  kind,
  presetKey,
  notesMd,
}: {
  courseId: string;
  item: ClassifiedItem;
  kind: DocumentKind;
  presetKey?: string;
  /** Condensed study notes for this item. When present the questions and
   *  worksheet are drafted from THESE (well under the model clamp), so they
   *  cover the whole source instead of its first 60k characters. */
  notesMd?: string;
}): React.ReactElement {
  const sourceText = notesMd?.trim() ? notesMd : item.text;
  // Single-call lanes read only the first MODEL_INPUT_CHARS: say so instead of
  // silently dropping the end of a long source.
  const cutShort = sourceText.length > MODEL_INPUT_CHARS;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [quizletDraft, setQuizletDraft] = useState<{
    quizlets: Quizlet[];
    simulated: boolean;
  } | null>(null);
  const [worksheetDraft, setWorksheetDraft] = useState<{
    title: string;
    markdown: string;
    keyMd: string;
    worksheet: Worksheet;
    presetKey?: string;
    simulated: boolean;
  } | null>(null);
  const [gradedDraft, setGradedDraft] = useState<{
    title: string;
    questions: ParsedQuestion[];
    simulated: boolean;
  } | null>(null);

  function runQuizlets(): void {
    setError(null);
    startTransition(async () => {
      const res = await draftQuizlets({ courseId, text: sourceText, presetKey });
      if (res.error || !res.quizlets) {
        setError(res.error ?? "Couldn't draft quizlets.");
        return;
      }
      if (res.quizlets.length === 0) {
        setError("Couldn't find enough in this reading to draft a knowledge check.");
        return;
      }
      setGradedDraft(null);
      setWorksheetDraft(null);
      setQuizletDraft({ quizlets: res.quizlets, simulated: Boolean(res.simulated) });
    });
  }

  function runGraded(): void {
    setError(null);
    startTransition(async () => {
      const res = await draftGradedQuestions({
        courseId,
        text: sourceText,
        fromQuiz: kind === "quiz" && !notesMd,
      });
      if (res.error || !res.questions) {
        setError(res.error ?? "Couldn't draft questions.");
        return;
      }
      if (res.questions.length === 0) {
        setError("No questions could be drafted from this.");
        return;
      }
      setQuizletDraft(null);
      setWorksheetDraft(null);
      setGradedDraft({
        title: res.title ?? "Imported quiz",
        questions: res.questions,
        simulated: Boolean(res.simulated),
      });
    });
  }

  function runWorksheet(): void {
    setError(null);
    startTransition(async () => {
      const res = await draftWorksheet({ courseId, text: sourceText, presetKey });
      if (res.error || !res.worksheet || !res.markdown) {
        setError(res.error ?? "Couldn't draft a worksheet.");
        return;
      }
      setQuizletDraft(null);
      setGradedDraft(null);
      setWorksheetDraft({
        title: res.worksheet.title,
        markdown: res.markdown,
        keyMd: res.keyMd ?? "",
        worksheet: res.worksheet,
        presetKey: res.presetKey,
        simulated: Boolean(res.simulated),
      });
    });
  }

  return (
    <div className="mt-3 rounded-md border border-dashed border-primary/30 bg-primary/5 p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold">
        <Sparkles className="h-3.5 w-3.5 text-primary" />
        Draft with AI
      </p>
      {notesMd?.trim() && (
        <p className="mt-1 text-xs text-muted-foreground">
          Drafting from your condensed study notes, so the questions cover the
          whole source.
        </p>
      )}
      {cutShort && (
        <p
          className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900"
          role="status"
        >
          Only the first ~{readFraction(sourceText.length)}% of this source (about{" "}
          {Math.round(MODEL_INPUT_CHARS / 1000)}k of{" "}
          {Math.round(sourceText.length / 1000)}k characters) will be read, so
          anything after that point gets no questions. Condense it first: set the
          type to Lesson and use <strong>Condense into study notes</strong>, or
          import it a section at a time.
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {kind !== "syllabus" && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={runQuizlets}
            disabled={pending}
          >
            Draft quizlets from this reading
          </Button>
        )}
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={runGraded}
          disabled={pending}
        >
          Draft graded questions
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={runWorksheet}
          disabled={pending}
        >
          Draft worksheet &amp; essay
        </Button>
        {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {error && (
        <p className="mt-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      )}

      {quizletDraft && (
        <QuizletDraftReview
          courseId={courseId}
          sourceTitle={item.label}
          quizlets={quizletDraft.quizlets}
          simulated={quizletDraft.simulated}
          onClose={() => setQuizletDraft(null)}
        />
      )}

      {worksheetDraft && (
        <WorksheetDraftReview
          courseId={courseId}
          initialTitle={worksheetDraft.title}
          initialMarkdown={worksheetDraft.markdown}
          initialKey={worksheetDraft.keyMd}
          worksheet={worksheetDraft.worksheet}
          presetKey={worksheetDraft.presetKey}
          simulated={worksheetDraft.simulated}
          onClose={() => setWorksheetDraft(null)}
        />
      )}

      {gradedDraft && (
        <GradedDraftReview
          courseId={courseId}
          initialTitle={gradedDraft.title}
          questions={gradedDraft.questions}
          simulated={gradedDraft.simulated}
          onClose={() => setGradedDraft(null)}
        />
      )}
    </div>
  );
}

// ── worksheet draft review → assignment ───────────────────────────────────────

function WorksheetDraftReview({
  courseId,
  initialTitle,
  initialMarkdown,
  initialKey,
  worksheet,
  presetKey,
  simulated,
  onClose,
}: {
  courseId: string;
  initialTitle: string;
  initialMarkdown: string;
  initialKey: string;
  worksheet: Worksheet;
  presetKey?: string;
  simulated: boolean;
  onClose: () => void;
}): React.ReactElement {
  const [title, setTitle] = useState(initialTitle);
  const [markdown, setMarkdown] = useState(initialMarkdown);
  const [keyMd, setKeyMd] = useState(initialKey);
  const [points, setPoints] = useState(100);
  const [error, setError] = useState<string | null>(null);
  const [assignmentId, setAssignmentId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function create(): void {
    setError(null);
    startTransition(async () => {
      const res = await acceptWorksheet({
        courseId,
        title,
        instructionsMd: markdown,
        answerKeyMd: keyMd,
        worksheet,
        presetKey,
        pointsPossible: points,
      });
      if (res.error || !res.assignmentId) {
        setError(res.error ?? "Couldn't create the assignment.");
        return;
      }
      setAssignmentId(res.assignmentId);
    });
  }

  if (assignmentId) {
    return (
      <div className="mt-3 rounded-md border border-success/40 bg-success/5 p-3">
        <p className="text-sm font-medium text-success">
          Created the assignment. Students fill it in on screen, and can still print it.
        </p>
        <Link
          href={`/courses/${courseId}/manage/assignments`}
          className="mt-1 inline-block text-sm font-medium text-primary hover:underline"
        >
          Open assignments →
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-md border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Review the drafted worksheet</p>
        <SimulatedBadge simulated={simulated} />
      </div>
      <p className="text-xs text-muted-foreground">
        A mix of activities chosen by the curriculum preset. Edit freely. This
        becomes a fillable on-screen worksheet (also printable) built from the
        drafted activities. Edits to the markdown below change only the printed
        text, not the on-screen form. Enrolled students see it as soon as it is
        created. The answer key below is
        staff-only and is never shown to students.
      </p>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Assignment title
        <Input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Instructions (markdown)
        <Textarea
          rows={16}
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
          className="font-mono text-sm"
        />
      </label>
      {keyMd && (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Instructor answer key (staff only)
          <Textarea
            rows={10}
            value={keyMd}
            onChange={(e) => setKeyMd(e.target.value)}
            className="font-mono text-sm"
          />
        </label>
      )}
      <label className="flex w-32 flex-col gap-1 text-xs text-muted-foreground">
        Points
        <Input
          type="number"
          min={1}
          value={points}
          onChange={(e) => setPoints(Number(e.target.value) || 100)}
        />
      </label>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" onClick={create} disabled={pending || !markdown.trim()}>
          {pending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Creating…
            </>
          ) : (
            "Create assignment"
          )}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

// ── quizlet draft review → new draft lesson ──────────────────────────────────

type QuizletRow = { q: Quizlet; include: boolean };

function QuizletDraftReview({
  courseId,
  sourceTitle,
  quizlets,
  simulated,
  onClose,
}: {
  courseId: string;
  sourceTitle: string;
  quizlets: Quizlet[];
  simulated: boolean;
  onClose: () => void;
}): React.ReactElement {
  const [rows, setRows] = useState<QuizletRow[]>(
    quizlets.map((q) => ({ q, include: true }))
  );
  const [error, setError] = useState<string | null>(null);
  const [lessonId, setLessonId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const accepted = rows.filter((r) => r.include).map((r) => r.q);

  function setQ(i: number, q: Quizlet): void {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, q } : r)));
  }

  function insert(): void {
    setError(null);
    startTransition(async () => {
      const res = await createQuizletLesson({
        courseId,
        sourceTitle,
        quizlets: accepted,
      });
      if (res.error || !res.lessonId) {
        setError(res.error ?? "Couldn't create the lesson.");
        return;
      }
      setLessonId(res.lessonId);
    });
  }

  if (lessonId) {
    return (
      <div className="mt-3 rounded-md border border-success/40 bg-success/5 p-3">
        <p className="text-sm font-medium text-success">
          Created a draft lesson with {accepted.length} knowledge-check question
          {accepted.length === 1 ? "" : "s"}.
        </p>
        <Link
          href={`/courses/${courseId}/manage/lessons/${lessonId}`}
          className="mt-1 inline-block text-sm font-medium text-primary hover:underline"
        >
          Open the draft lesson →
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-md border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Review drafted quizlets</p>
        <SimulatedBadge simulated={simulated} />
      </div>
      <p className="text-xs text-muted-foreground">
        These are ungraded in-lesson knowledge checks. Edit anything, uncheck
        what you don&apos;t want, then add them as a new draft lesson.
      </p>

      {rows.map((row, i) => (
        <QuizletRowEditor
          key={i}
          index={i}
          row={row}
          onToggle={() =>
            setRows((prev) =>
              prev.map((r, j) => (j === i ? { ...r, include: !r.include } : r))
            )
          }
          onChange={(q) => setQ(i, q)}
        />
      ))}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={insert}
          disabled={pending || accepted.length === 0}
        >
          {pending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Creating…
            </>
          ) : (
            `Insert ${accepted.length} into a lesson`
          )}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function QuizletRowEditor({
  index,
  row,
  onToggle,
  onChange,
}: {
  index: number;
  row: QuizletRow;
  onToggle: () => void;
  onChange: (q: Quizlet) => void;
}): React.ReactElement {
  const { q, include } = row;

  function setOption(oi: number, text: string): void {
    onChange({ ...q, options: q.options.map((o, j) => (j === oi ? text : o)) });
  }
  function addOption(): void {
    onChange({ ...q, options: [...q.options, ""] });
  }
  function removeOption(oi: number): void {
    const options = q.options.filter((_, j) => j !== oi);
    let correct = q.correct;
    if (oi === q.correct) correct = 0;
    else if (oi < q.correct) correct = q.correct - 1;
    onChange({ ...q, options, correct });
  }

  return (
    <div className={cn("rounded-md border border-border p-3", !include && "opacity-50")}>
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={include}
          onChange={onToggle}
          aria-label={`Include question ${index + 1}`}
          className="mt-1 accent-[var(--primary)]"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Input
            value={q.prompt}
            onChange={(e) => onChange({ ...q, prompt: e.target.value })}
            disabled={!include}
            placeholder="Question prompt"
            className="font-medium"
          />
          {q.options.map((opt, oi) => (
            <div key={oi} className="flex items-center gap-2">
              <input
                type="radio"
                name={`ql-${index}-correct`}
                checked={q.correct === oi}
                onChange={() => onChange({ ...q, correct: oi })}
                disabled={!include}
                aria-label={`Mark option ${oi + 1} correct`}
                className="accent-success"
              />
              <Input
                value={opt}
                onChange={(e) => setOption(oi, e.target.value)}
                disabled={!include}
                placeholder={`Option ${oi + 1}`}
                className="h-8 text-sm"
              />
              {q.options.length > 2 && (
                <button
                  type="button"
                  aria-label="Remove option"
                  onClick={() => removeOption(oi)}
                  disabled={!include}
                  className="text-muted-foreground hover:text-destructive disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          {q.options.length < 6 && include && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-fit text-muted-foreground"
              onClick={addOption}
            >
              <Plus className="h-3.5 w-3.5" /> Add option
            </Button>
          )}
          <Input
            value={q.explain ?? ""}
            onChange={(e) => onChange({ ...q, explain: e.target.value })}
            disabled={!include}
            placeholder="Explanation shown after answering (optional)"
            className="h-8 text-sm italic"
          />
        </div>
      </div>
    </div>
  );
}

// ── graded-question draft review → acceptQuiz (secure path) ───────────────────

type GradedRow = { q: ParsedQuestion; include: boolean };

export function GradedDraftReview({
  courseId,
  initialTitle,
  questions,
  simulated,
  onClose,
}: {
  courseId: string;
  initialTitle: string;
  questions: ParsedQuestion[];
  simulated: boolean;
  onClose: () => void;
}): React.ReactElement {
  const [title, setTitle] = useState(initialTitle);
  const [rows, setRows] = useState<GradedRow[]>(
    questions.map((q) => ({ q, include: true }))
  );
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ quizId: string; inserted: number; dropped: number } | null>(null);
  const [pending, startTransition] = useTransition();

  const included = rows.filter((r) => r.include).map((r) => r.q);

  function setQ(i: number, q: ParsedQuestion): void {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, q } : r)));
  }

  function create(): void {
    setError(null);
    startTransition(async () => {
      const res = await acceptQuiz({ courseId, title, questions: included });
      if (res.error) {
        setError(res.error);
        if (res.quizId) setResult({ quizId: res.quizId, inserted: 0, dropped: 0 });
        return;
      }
      setResult({
        quizId: res.quizId!,
        inserted: res.inserted ?? included.length,
        dropped: res.dropped ?? 0,
      });
    });
  }

  if (result) {
    return (
      <div className="mt-3 rounded-md border border-success/40 bg-success/5 p-3">
        <p className="text-sm font-medium text-success">
          Created a quiz with {result.inserted} question
          {result.inserted === 1 ? "" : "s"}
          {result.dropped > 0
            ? `, ${result.dropped} to finish in the builder`
            : ""}
          .
        </p>
        <Link
          href={`/courses/${courseId}/manage/quizzes/${result.quizId}`}
          className="mt-1 inline-block text-sm font-medium text-primary hover:underline"
        >
          Review this quiz in the builder →
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-md border border-border bg-card p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Review drafted questions</p>
        <SimulatedBadge simulated={simulated} />
      </div>
      <p className="text-xs text-muted-foreground">
        These become a graded quiz through the normal secure path. Edit anything,
        uncheck what you don&apos;t want. Flagged rows still need a correct answer
        — you can finish those in the builder.
      </p>

      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Quiz title
        <Input value={title} onChange={(e) => setTitle(e.target.value)} />
      </label>

      {rows.map((row, i) => (
        <GradedRowEditor
          key={i}
          index={i}
          row={row}
          onToggle={() =>
            setRows((prev) =>
              prev.map((r, j) => (j === i ? { ...r, include: !r.include } : r))
            )
          }
          onChange={(q) => setQ(i, q)}
        />
      ))}

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={create}
          disabled={pending || included.length === 0}
        >
          {pending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Creating…
            </>
          ) : (
            `Create quiz (${included.length})`
          )}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function GradedRowEditor({
  index,
  row,
  onToggle,
  onChange,
}: {
  index: number;
  row: GradedRow;
  onToggle: () => void;
  onChange: (q: ParsedQuestion) => void;
}): React.ReactElement {
  const { q, include } = row;
  const isTf = q.kind === "true_false";

  function setOption(oi: number, text: string): void {
    onChange({ ...q, options: q.options.map((o, j) => (j === oi ? text : o)) });
  }
  function addOption(): void {
    onChange({ ...q, options: [...q.options, ""] });
  }
  function removeOption(oi: number): void {
    const options = q.options.filter((_, j) => j !== oi);
    let correctIndex = q.correctIndex;
    if (oi === q.correctIndex) correctIndex = -1;
    else if (oi < q.correctIndex) correctIndex = q.correctIndex - 1;
    onChange({ ...q, options, correctIndex });
  }

  return (
    <div className={cn("rounded-md border border-border p-3", !include && "opacity-50")}>
      <div className="flex items-start gap-2">
        <input
          type="checkbox"
          checked={include}
          onChange={onToggle}
          aria-label={`Include question ${index + 1}`}
          className="mt-1 accent-[var(--primary)]"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-center gap-2">
            <Textarea
              rows={2}
              value={q.prompt}
              onChange={(e) => onChange({ ...q, prompt: e.target.value })}
              disabled={!include}
              placeholder="Question prompt"
              className="font-medium"
            />
            {q.confidence === "low" && (
              <Badge variant="warning" className="shrink-0">
                Check
              </Badge>
            )}
          </div>
          {q.options.map((opt, oi) => (
            <div key={oi} className="flex items-center gap-2">
              <input
                type="radio"
                name={`gr-${index}-correct`}
                checked={q.correctIndex === oi}
                onChange={() => onChange({ ...q, correctIndex: oi })}
                disabled={!include}
                aria-label={`Mark option ${oi + 1} correct`}
                className="accent-success"
              />
              <Input
                value={opt}
                onChange={(e) => setOption(oi, e.target.value)}
                disabled={!include || isTf}
                placeholder={`Option ${oi + 1}`}
                className="h-8 text-sm"
              />
              {!isTf && q.options.length > 2 && (
                <button
                  type="button"
                  aria-label="Remove option"
                  onClick={() => removeOption(oi)}
                  disabled={!include}
                  className="text-muted-foreground hover:text-destructive disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          {!isTf && q.options.length < 6 && include && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="w-fit text-muted-foreground"
              onClick={addOption}
            >
              <Plus className="h-3.5 w-3.5" /> Add option
            </Button>
          )}
          {q.reasons.length > 0 && (
            <p className="text-xs text-amber-700">{q.reasons.join(" · ")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
