// Component: activities.
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Camera, Check, Eraser, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET, submissionPath } from "@/lib/storage-paths";
import { attemptOrder, type AttemptSeed, type FormActivity } from "@/lib/curriculum/worksheet-form";
import { cn } from "@/lib/utils";

export type ActivityCtx = {
  n: number;
  value: unknown;
  /** Pass a value, or an updater of the LATEST stored value (so rapid edits never overwrite each other). */
  set: (v: ((prev: unknown) => unknown) | string | unknown[]) => void;
  disabled: boolean;
  seed: AttemptSeed;
  /** Right/wrong per item, present only just after a submit. */
  flags?: boolean[];
  courseId: string;
};

const letter = (i: number): string => String.fromCharCode(65 + i);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");
function setAt(list: unknown[], i: number, v: unknown, len: number): unknown[] {
  const next: unknown[] = Array.from({ length: len }, (_, k) => list[k] ?? null);
  next[i] = v;
  return next;
}

function Mark({ ok }: { ok?: boolean }): React.ReactElement | null {
  if (ok === undefined) return null;
  return ok ? (
    <span className="inline-flex items-center gap-1 text-xs font-bold text-success-ink" aria-label="Correct">
      <Check className="h-4 w-4" /> Correct
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs font-bold text-destructive" aria-label="Not quite">
      <X className="h-4 w-4" /> Not quite
    </span>
  );
}

const fieldCls = "w-full";
const selectCls =
  "focus-ring h-11 w-full rounded-[10px] border border-border-strong bg-card px-3 text-[15px] disabled:opacity-60";

function Prompted({
  index,
  prompt,
  children,
  ok,
}: {
  index: number;
  prompt: React.ReactNode;
  children: React.ReactNode;
  ok?: boolean;
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-[15.5px] font-medium leading-snug">
        <span className="mr-1.5 font-bold text-primary-ink">{index + 1}.</span>
        {prompt}
      </p>
      {children}
      <Mark ok={ok} />
    </div>
  );
}

/** One textarea per prompt: short answer, word study, case study, discussion, application, reflection, prayer. */
function TextPrompts({ a, c }: { a: Extract<FormActivity, { prompts: string[] }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value);
  return (
    <div className="flex flex-col gap-5">
      {a.type === "case_study" && a.scenario && (
        <blockquote className="rounded-[12px] border-l-4 border-primary bg-primary-soft/50 px-4 py-3 text-[15px] leading-relaxed">
          {a.scenario}
        </blockquote>
      )}
      {a.type === "word_study" && a.term && (
        <p className="rounded-[12px] bg-muted px-4 py-3 text-[15px]">
          <span className="font-bold">Word:</span> {a.term}
          {a.original ? ` (${a.original})` : ""}
          {a.gloss ? `. ${a.gloss}` : ""}
        </p>
      )}
      {a.prompts.map((p, i) => (
        <Prompted key={i} index={i} prompt={p}>
          <Textarea
            rows={3}
            value={text(list[i])}
            disabled={c.disabled}
            onChange={(e) => c.set((prev) => setAt(arr(prev), i, e.target.value, a.prompts.length))}
            aria-label={`Answer ${i + 1}`}
            className={fieldCls}
          />
        </Prompted>
      ))}
    </div>
  );
}

function FillBlank({ a, c }: { a: Extract<FormActivity, { type: "fill_blank" }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value);
  const bank = useMemo(() => {
    if (!a.wordBank) return null;
    return attemptOrder(a.wordBank.length, c.seed, `a${c.n}:bank`).map((d) => a.wordBank![d]);
  }, [a.wordBank, c.seed, c.n]);
  return (
    <div className="flex flex-col gap-4">
      {bank && (
        <p className="rounded-[12px] bg-muted px-4 py-3 text-[15px]">
          <span className="font-bold">Word bank:</span> {bank.join(" · ")}
        </p>
      )}
      {a.items.map((it, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          <label className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[15.5px] leading-snug">
            <span className="font-bold text-primary-ink">{i + 1}.</span>
            <span>{it.before}</span>
            <Input
              value={text(list[i])}
              disabled={c.disabled}
              onChange={(e) => c.set((prev) => setAt(arr(prev), i, e.target.value, a.items.length))}
              aria-label={`Blank ${i + 1}`}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              className="h-10 w-44 max-w-full"
            />
            <span>{it.after}</span>
          </label>
          <Mark ok={c.flags?.[i]} />
        </div>
      ))}
    </div>
  );
}

function Matching({ a, c }: { a: Extract<FormActivity, { type: "matching" }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value);
  // Right-hand choices in this attempt's order. Stored answer = stable index into a.rights.
  const order = useMemo(() => attemptOrder(a.rights.length, c.seed, `a${c.n}:rights`), [a.rights.length, c.seed, c.n]);
  const leftOrder = useMemo(() => attemptOrder(a.lefts.length, c.seed, `a${c.n}:lefts`), [a.lefts.length, c.seed, c.n]);
  return (
    <div className="flex flex-col gap-4">
      <ol className="flex flex-col gap-1 rounded-[12px] bg-muted px-4 py-3 text-[14.5px]" aria-label="Choices">
        {order.map((stable, d) => (
          <li key={stable}>
            <span className="mr-1.5 font-bold text-primary-ink">{letter(d)}.</span>
            {a.rights[stable]}
          </li>
        ))}
      </ol>
      {leftOrder.map((stable, pos) => {
        const cur = list[stable];
        const shown = typeof cur === "number" ? order.indexOf(cur) : -1;
        return (
          <Prompted key={stable} index={pos} prompt={a.lefts[stable]} ok={c.flags?.[stable]}>
            <select
              className={selectCls}
              disabled={c.disabled}
              value={shown >= 0 ? String(shown) : ""}
              aria-label={`Match for ${a.lefts[stable]}`}
              onChange={(e) => {
                const d = e.target.value === "" ? null : Number(e.target.value);
                c.set((prev) => setAt(arr(prev), stable, d === null ? null : order[d], a.lefts.length));
              }}
            >
              <option value="">Choose…</option>
              {order.map((s, d) => (
                <option key={s} value={d}>
                  {letter(d)}. {a.rights[s]}
                </option>
              ))}
            </select>
          </Prompted>
        );
      })}
    </div>
  );
}

function Sequencing({ a, c }: { a: Extract<FormActivity, { type: "sequencing" }>; c: ActivityCtx }): React.ReactElement {
  const start = useMemo(() => attemptOrder(a.items.length, c.seed, `a${c.n}:seq`), [a.items.length, c.seed, c.n]);
  const cur = Array.isArray(c.value) && c.value.length === a.items.length ? (c.value as number[]) : start;
  const touched = Array.isArray(c.value) && c.value.length === a.items.length;
  function move(i: number, dir: -1 | 1): void {
    const j = i + dir;
    if (j < 0 || j >= cur.length) return;
    const next = [...cur];
    [next[i], next[j]] = [next[j], next[i]];
    c.set(next);
  }
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-2">
        {cur.map((stable, i) => (
          <li key={stable} className="flex items-center gap-2 rounded-[12px] border border-border-strong bg-card p-2 pl-3">
            <span className="w-6 shrink-0 text-center font-bold text-primary-ink">{i + 1}</span>
            <span className="min-w-0 flex-1 text-[15px] leading-snug">{a.items[stable]}</span>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={c.disabled || i === 0}
              onClick={() => move(i, -1)}
              aria-label={`Move up: ${a.items[stable]}`}
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={c.disabled || i === cur.length - 1}
              onClick={() => move(i, 1)}
              aria-label={`Move down: ${a.items[stable]}`}
            >
              <ArrowDown className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ol>
      {!touched && !c.disabled && (
        <Button type="button" variant="secondary" size="sm" className="w-fit" onClick={() => c.set([...cur])}>
          This order is my answer
        </Button>
      )}
      {c.flags && <Mark ok={c.flags.every(Boolean)} />}
    </div>
  );
}

function TrueFalse({ a, c }: { a: Extract<FormActivity, { type: "true_false" }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value) as ({ v?: boolean; fix?: string } | null)[];
  const order = useMemo(() => attemptOrder(a.statements.length, c.seed, `a${c.n}:tf`), [a.statements.length, c.seed, c.n]);
  function put(i: number, patch: { v?: boolean; fix?: string }): void {
    c.set((prev) => {
      const cur = arr(prev) as ({ v?: boolean; fix?: string } | null)[];
      const next = Array.from({ length: a.statements.length }, (_, k) => cur[k] ?? null);
      next[i] = { ...(next[i] ?? {}), ...patch };
      return next;
    });
  }
  return (
    <div className="flex flex-col gap-5">
      {order.map((stable, pos) => {
        const row = list[stable] ?? {};
        const name = `ws-${c.n}-tf-${stable}`;
        return (
          <Prompted key={stable} index={pos} prompt={a.statements[stable]} ok={c.flags?.[stable]}>
            <div role="radiogroup" aria-label={`True or false: ${a.statements[stable]}`} className="flex gap-2">
              {[true, false].map((v) => (
                <label
                  key={String(v)}
                  className={cn(
                    "focus-within:ring-2 flex h-11 min-w-24 flex-1 cursor-pointer items-center justify-center gap-2 rounded-[12px] border-2 text-[15px] font-semibold sm:flex-none sm:px-6",
                    row.v === v ? "border-primary bg-primary-soft text-primary-ink" : "border-border-strong bg-card",
                    c.disabled && "cursor-default opacity-70"
                  )}
                >
                  <input
                    type="radio"
                    name={name}
                    className="sr-only"
                    checked={row.v === v}
                    disabled={c.disabled}
                    onChange={() => put(stable, { v })}
                  />
                  {v ? "True" : "False"}
                </label>
              ))}
            </div>
            {row.v === false && (
              <label className="flex flex-col gap-1 text-sm text-muted-foreground">
                Correct it: rewrite the statement so it is true
                <Input
                  value={row.fix ?? ""}
                  disabled={c.disabled}
                  onChange={(e) => put(stable, { fix: e.target.value })}
                  className={fieldCls}
                />
              </label>
            )}
          </Prompted>
        );
      })}
    </div>
  );
}

function Scripture({ a, c }: { a: Extract<FormActivity, { type: "scripture_lookup" }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value) as ({ says?: string; connects?: string } | null)[];
  function put(i: number, patch: { says?: string; connects?: string }): void {
    c.set((prev) => {
      const cur = arr(prev) as ({ says?: string; connects?: string } | null)[];
      const next = Array.from({ length: a.items.length }, (_, k) => cur[k] ?? null);
      next[i] = { ...(next[i] ?? {}), ...patch };
      return next;
    });
  }
  return (
    <div className="flex flex-col gap-6">
      {a.items.map((it, i) => (
        <Prompted key={i} index={i} prompt={<><strong>{it.reference}</strong>: {it.prompt}</>}>
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">
            What it says, in your own words
            <Textarea rows={2} disabled={c.disabled} value={list[i]?.says ?? ""} onChange={(e) => put(i, { says: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-sm text-muted-foreground">
            How it connects
            <Textarea rows={2} disabled={c.disabled} value={list[i]?.connects ?? ""} onChange={(e) => put(i, { connects: e.target.value })} />
          </label>
        </Prompted>
      ))}
    </div>
  );
}

function Compare({ a, c }: { a: Extract<FormActivity, { type: "compare_contrast" }>; c: ActivityCtx }): React.ReactElement {
  const rows = arr(c.value) as (string[] | null)[];
  function put(r: number, col: number, v: string): void {
    c.set((prev) => {
      const cur = arr(prev) as (string[] | null)[];
      const next = Array.from({ length: a.aspects.length }, (_, k) => [...(cur[k] ?? ["", ""])]);
      next[r][col] = v;
      return next;
    });
  }
  return (
    <div className="-mx-1 overflow-x-auto px-1">
      <table className="w-full min-w-[34rem] border-separate border-spacing-2 text-[15px]">
        <thead>
          <tr>
            <th className="w-1/5" />
            {a.subjects.map((s) => (
              <th key={s} scope="col" className="text-left font-bold">
                {s}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {a.aspects.map((asp, r) => (
            <tr key={r}>
              <th scope="row" className="text-left align-top font-semibold">
                {asp}
              </th>
              {[0, 1].map((col) => (
                <td key={col} className="align-top">
                  <Textarea
                    rows={2}
                    disabled={c.disabled}
                    value={rows[r]?.[col] ?? ""}
                    onChange={(e) => put(r, col, e.target.value)}
                    aria-label={`${asp}, ${a.subjects[col]}`}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).join(" ");

function MemoryVerse({ a, c }: { a: Extract<FormActivity, { type: "memory_verse" }>; c: ActivityCtx }): React.ReactElement {
  const typed = text(c.value);
  const [hidden, setHidden] = useState(false);
  const verse = a.text ?? "";
  let feedback: React.ReactNode = null;
  if (verse && typed.trim()) {
    const want = norm(verse).split(" ");
    const got = norm(typed).split(" ");
    let ok = 0;
    while (ok < got.length && ok < want.length && got[ok] === want[ok]) ok++;
    feedback =
      ok === want.length && got.length === want.length ? (
        <span className="font-bold text-success-ink">Word for word. Well done.</span>
      ) : ok < got.length ? (
        <span className="text-warning-ink">Check word {ok + 1}. {ok} word{ok === 1 ? "" : "s"} right so far.</span>
      ) : (
        <span className="text-muted-foreground">{ok} of {want.length} words so far. Keep going.</span>
      );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15.5px] font-semibold">{a.reference}</p>
      {verse && (
        <blockquote className={cn("rounded-[12px] border-l-4 border-primary bg-primary-soft/50 px-4 py-3 text-[15.5px] leading-relaxed", hidden && "select-none blur-sm")}>
          {verse}
        </blockquote>
      )}
      <p className="text-[15px]">{a.task}</p>
      {verse && (
        <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setHidden((h) => !h)}>
          {hidden ? "Show the verse" : "Hide the verse and try from memory"}
        </Button>
      )}
      <Textarea
        rows={4}
        disabled={c.disabled}
        value={typed}
        onChange={(e) => c.set(e.target.value)}
        aria-label={`Type ${a.reference}`}
        spellCheck={false}
      />
      {feedback && <p role="status" className="text-sm">{feedback}</p>}
    </div>
  );
}

function Essay({ a, c }: { a: Extract<FormActivity, { type: "essay" }>; c: ActivityCtx }): React.ReactElement {
  const v = text(c.value);
  const words = v.trim() ? v.trim().split(/\s+/).length : 0;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[15.5px] leading-relaxed">{a.prompt}</p>
      {a.points?.length ? (
        <div className="text-sm text-muted-foreground">
          A strong answer will:
          <ul className="ml-5 list-disc">{a.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      ) : null}
      <Textarea rows={10} disabled={c.disabled} value={v} onChange={(e) => c.set(e.target.value)} aria-label="Your essay" />
      <p className="text-xs text-muted-foreground">
        {words} word{words === 1 ? "" : "s"}
        {a.words ? ` · aim for about ${a.words}` : ""}
      </p>
    </div>
  );
}

function WordScramble({ a, c }: { a: Extract<FormActivity, { type: "word_scramble" }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value);
  return (
    <div className="flex flex-col gap-5">
      {a.items.map((it, i) => (
        <Prompted key={i} index={i} prompt={<><strong className="tracking-widest">{it.scrambled}</strong> <span className="text-muted-foreground">({it.hint})</span></>} ok={c.flags?.[i]}>
          <Input
            value={text(list[i])}
            disabled={c.disabled}
            onChange={(e) => c.set((prev) => setAt(arr(prev), i, e.target.value, a.items.length))}
            aria-label={`Unscramble word ${i + 1}`}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            className="h-12 max-w-xs text-lg font-semibold uppercase tracking-widest"
          />
        </Prompted>
      ))}
    </div>
  );
}

function CircleAnswer({ a, c }: { a: Extract<FormActivity, { type: "circle_answer" }>; c: ActivityCtx }): React.ReactElement {
  const list = arr(c.value);
  const qOrder = useMemo(() => attemptOrder(a.items.length, c.seed, `a${c.n}:q`), [a.items.length, c.seed, c.n]);
  return (
    <div className="flex flex-col gap-7">
      {qOrder.map((stable, pos) => {
        const it = a.items[stable];
        const order = attemptOrder(it.choices.length, c.seed, `a${c.n}:c${stable}`);
        return (
          <Prompted key={stable} index={pos} prompt={<span className="text-lg">{it.prompt}</span>} ok={c.flags?.[stable]}>
            <div role="radiogroup" aria-label={it.prompt} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {order.map((choice, d) => {
                const on = list[stable] === choice;
                return (
                  <button
                    key={choice}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={c.disabled}
                    onClick={() => c.set((prev) => setAt(arr(prev), stable, choice, a.items.length))}
                    className={cn(
                      "focus-ring flex min-h-16 items-center gap-3 rounded-[16px] border-2 px-4 py-3 text-left text-lg font-semibold transition-colors",
                      on ? "border-primary bg-primary-soft text-primary-ink" : "border-border-strong bg-card hover:bg-muted"
                    )}
                  >
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full border-2 text-base", on ? "border-primary bg-primary text-primary-foreground" : "border-border-strong")}>
                      {letter(d)}
                    </span>
                    {it.choices[choice]}
                  </button>
                );
              })}
            </div>
          </Prompted>
        );
      })}
    </div>
  );
}

function TakeHome({ a, c }: { a: Extract<FormActivity, { type: "take_home" }>; c: ActivityCtx }): React.ReactElement {
  return (
    <div className="flex flex-col gap-3 text-[15.5px] leading-relaxed">
      <p><strong>For the parent or leader:</strong> {a.forParent}</p>
      <div>
        <strong>Talk about it:</strong>
        <ul className="ml-5 list-disc">{a.conversation.map((t, i) => <li key={i}>{t}</li>)}</ul>
      </div>
      <p><strong>Try this at home:</strong> {a.activity}</p>
      {a.prayer && <p><strong>Pray together:</strong> {a.prayer}</p>}
      <label className="flex flex-col gap-1 text-sm text-muted-foreground">
        Notes from your conversation (optional)
        <Textarea rows={3} disabled={c.disabled} value={text(c.value)} onChange={(e) => c.set(e.target.value)} />
      </label>
    </div>
  );
}

/**
 * Draw and tell. The picture is a PNG uploaded browser to Storage on an EXPLICIT "Save drawing"
 * (storage has no overwrite or delete, ADR-002, so autosave must never upload). A photo upload is
 * the fallback for paper drawings. The saved path goes into the answers like any other value.
 */
function DrawAndTell({ a, c, assignmentId, studentId }: { a: Extract<FormActivity, { type: "draw_and_tell" }>; c: ActivityCtx; assignmentId: string; studentId: string }): React.ReactElement {
  const val = (c.value ?? {}) as { draw?: string; tell?: string };
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const dirty = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState("#1c1b22");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [replace, setReplace] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!val.draw) return;
    void createClient()
      .storage.from(STORAGE_BUCKET)
      .createSignedUrl(val.draw, 3600)
      .then(({ data }) => alive && setUrl(data?.signedUrl ?? null));
    return () => {
      alive = false;
    };
  }, [val.draw]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cv.width, cv.height);
    dirty.current = false;
  }, [replace, val.draw]);

  function pos(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const cv = canvasRef.current!;
    const r = cv.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * cv.width, y: ((e.clientY - r.top) / r.height) * cv.height };
  }
  function down(e: React.PointerEvent<HTMLCanvasElement>): void {
    if (c.disabled) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = pos(e);
    ctx.strokeStyle = color;
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x + 0.01, p.y + 0.01);
    ctx.stroke();
    dirty.current = true;
  }
  function move(e: React.PointerEvent<HTMLCanvasElement>): void {
    if (!drawing.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  function clear(): void {
    const cv = canvasRef.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, cv.width, cv.height);
    dirty.current = false;
  }
  async function upload(blob: Blob, name: string): Promise<void> {
    setBusy(true);
    setErr(null);
    try {
      const path = submissionPath(c.courseId, assignmentId, studentId, name);
      const { error } = await createClient().storage.from(STORAGE_BUCKET).upload(path, blob, { contentType: blob.type || "image/png" });
      if (error) {
        setErr(error.message);
        return;
      }
      c.set((prev) => ({ ...((prev ?? {}) as object), draw: path }));
      setReplace(false);
    } finally {
      setBusy(false);
    }
  }
  function save(): void {
    const cv = canvasRef.current;
    if (!cv || !dirty.current) {
      setErr("Draw something first.");
      return;
    }
    cv.toBlob((b) => (b ? void upload(b, "drawing.png") : setErr("Couldn't save the drawing.")), "image/png");
  }

  const showCanvas = !val.draw || replace;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-[16px] leading-relaxed"><strong>Draw:</strong> {a.drawPrompt}</p>
      {!showCanvas && val.draw && url && (
        // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, not optimizable
        <img src={url} alt="Your saved drawing" className="max-h-80 w-full max-w-lg rounded-[12px] border border-border-strong bg-white object-contain" />
      )}
      {showCanvas && (
        <div className="flex max-w-lg flex-col gap-2">
          <canvas
            ref={canvasRef}
            width={800}
            height={600}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={() => (drawing.current = false)}
            onPointerCancel={() => (drawing.current = false)}
            aria-label="Drawing area"
            className="w-full touch-none rounded-[12px] border-2 border-border-strong bg-white"
            style={{ aspectRatio: "4 / 3" }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {["#1c1b22", "#dc2626", "#2563eb", "#16a34a", "#ca8a04"].map((col) => (
              <button
                key={col}
                type="button"
                aria-label={`Pen colour ${col}`}
                aria-pressed={color === col}
                onClick={() => setColor(col)}
                className={cn("h-9 w-9 rounded-full border-2", color === col ? "border-foreground" : "border-white shadow")}
                style={{ background: col }}
              />
            ))}
            <Button type="button" variant="outline" size="sm" onClick={clear} disabled={c.disabled}>
              <Eraser className="h-4 w-4" /> Clear
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {showCanvas ? (
          <Button type="button" size="touch" onClick={save} disabled={busy || c.disabled}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save drawing
          </Button>
        ) : (
          <Button type="button" variant="outline" onClick={() => setReplace(true)} disabled={c.disabled}>
            Draw a new picture
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy || c.disabled} onClick={() => fileRef.current?.click()}>
          <Camera className="h-4 w-4" /> Use a photo instead
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f, f.name);
            e.target.value = "";
          }}
        />
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      <label className="flex flex-col gap-1.5 text-[16px]">
        <span><strong>Tell:</strong> {a.tellPrompt}</span>
        <Textarea rows={3} disabled={c.disabled} value={val.tell ?? ""} onChange={(e) => c.set((prev) => ({ ...((prev ?? {}) as object), tell: e.target.value }))} />
      </label>
    </div>
  );
}

export function ActivityBody({
  a,
  c,
  assignmentId,
  studentId,
}: {
  a: FormActivity;
  c: ActivityCtx;
  assignmentId: string;
  studentId: string;
}): React.ReactElement {
  switch (a.type) {
    case "fill_blank": return <FillBlank a={a} c={c} />;
    case "matching": return <Matching a={a} c={c} />;
    case "sequencing": return <Sequencing a={a} c={c} />;
    case "true_false": return <TrueFalse a={a} c={c} />;
    case "scripture_lookup": return <Scripture a={a} c={c} />;
    case "compare_contrast": return <Compare a={a} c={c} />;
    case "memory_verse": return <MemoryVerse a={a} c={c} />;
    case "essay": return <Essay a={a} c={c} />;
    case "draw_and_tell": return <DrawAndTell a={a} c={c} assignmentId={assignmentId} studentId={studentId} />;
    case "word_scramble": return <WordScramble a={a} c={c} />;
    case "circle_answer": return <CircleAnswer a={a} c={c} />;
    case "take_home": return <TakeHome a={a} c={c} />;
    default: return <TextPrompts a={a} c={c} />;
  }
}
