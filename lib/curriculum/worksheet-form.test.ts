// Unit tests for worksheet form.
import { describe, expect, it } from "vitest";
import { parseActivities, renderWorksheet, type Worksheet } from "./worksheet.ts";
import {
  activityRows, answersToText, asForm, attemptOrder, buildForm, checkAnswers, worksheetProgress,
  type Answers,
} from "./worksheet-form.ts";

const raw = [
  { type: "fill_blank", items: [{ sentence: "The heavens declare the ____ of God.", answer: "glory" }, { sentence: "Day after day they pour forth", answer: "speech" }] },
  { type: "matching", pairs: [{ left: "Law", right: "Perfect, reviving the soul" }, { left: "Statutes", right: "Trustworthy, making wise" }, { left: "Precepts", right: "Right, giving joy" }, { left: "Commands", right: "Radiant, giving light" }] },
  { type: "sequencing", items: ["Creation speaks", "The law restores", "A prayer for the heart", "Rock and Redeemer"] },
  { type: "true_false", items: [{ statement: "The sun is a tent", answer: true }, { statement: "Creation is silent", answer: false, correction: "Creation has a voice" }, { statement: "The law is flawed", answer: false, correction: "It is perfect" }] },
  { type: "circle_answer", items: [{ prompt: "Who is the Rock?", choices: ["Moses", "The LORD", "David"], answerIndex: 1 }, { prompt: "What is sweeter than honey?", choices: ["Gold", "The law", "Wine"], answerIndex: 1 }] },
  { type: "word_scramble", items: [{ word: "glory", hint: "God's weight" }, { word: "law", hint: "Torah" }] },
  { type: "short_answer", items: [{ prompt: "Why does the psalm shift?", answer: "SECRETMODELANSWER" }] },
];
const { activities } = parseActivities(raw);
const w: Worksheet = { title: "Psalm 19", intro: "Read Psalm 19.", activities };
const { form, key } = buildForm(w, { seed: w.title });
const seedA = { studentId: "stu-1", assignmentId: "asg-1", attempt: 1 };

describe("worksheet form", () => {
  it("parses every fixture activity", () => expect(activities).toHaveLength(raw.length));

  it("the student-safe form carries no key content", () => {
    const blob = JSON.stringify(form);
    for (const secret of ["SECRETMODELANSWER", "Creation has a voice", "It is perfect", "answerIndex", '"answer"', '"correction"']) {
      expect(blob).not.toContain(secret);
    }
    expect(blob).not.toContain('"glory"'); // blank answers
    expect(blob).not.toContain('"speech"');
    expect(asForm(JSON.parse(blob))).not.toBeNull();
  });

  it("form display indexes agree with the key (shuffle seed does not drift)", () => {
    const m = form.activities[1];
    if (m.type !== "matching") throw new Error("shape");
    const pairs = (activities[1] as Extract<typeof activities[number], { type: "matching" }>).pairs;
    key["1"].answers.forEach((d, i) => expect(m.rights[d as number]).toBe(pairs[i].right));
    const s = form.activities[2];
    if (s.type !== "sequencing") throw new Error("shape");
    expect(key["2"].answers.map((d) => s.items[d as number])).toEqual((activities[2] as { items: string[] }).items);
    const sc = form.activities[5];
    if (sc.type !== "word_scramble") throw new Error("shape");
    sc.items.forEach((it, i) => expect([...it.scrambled.replace(/ /g, "")].sort().join("")).toBe([...String(key["5"].answers[i])].sort().join("")));
  });

  it("matches the printed markdown for the same seed, and a renamed assignment cannot change it", () => {
    const md = renderWorksheet(w, { seed: w.title }).studentMd;
    const m = form.activities[1];
    if (m.type !== "matching") throw new Error("shape");
    m.lefts.forEach((l, i) => expect(md).toContain(`${i + 1}. ${l} | ${String.fromCharCode(65 + i)}. ${m.rights[i]} |`));
    const again = buildForm({ ...w, title: "Edited title" }, { seed: w.title });
    expect(again.form).toEqual(form);
  });

  it("answers are stored by stable id: a correct student scores full marks at ANY attempt order", () => {
    for (const attempt of [1, 2, 3, 7]) {
      const seed = { ...seedA, attempt };
      const m = form.activities[1];
      const c = form.activities[4];
      if (m.type !== "matching" || c.type !== "circle_answer") throw new Error("shape");
      // Walk the screen in this attempt's order, picking by what is READ, as a student would.
      const rightsOrder = attemptOrder(m.rights.length, seed, "a1:rights");
      const pairs = (activities[1] as Extract<typeof activities[number], { type: "matching" }>).pairs;
      const pick = m.lefts.map((l) => {
        const want = pairs.find((p) => p.left === l)!.right;
        return rightsOrder.find((s) => m.rights[s] === want)!;
      });
      const answers: Answers = {
        "0": ["Glory ", "SPEECH"],
        "1": pick,
        "2": key["2"].answers,
        "3": [{ v: true }, { v: false, fix: "x" }, { v: false }],
        "4": [1, 1],
        "5": ["glory", "LAW"],
      };
      const res = checkAnswers(form, key, answers);
      expect(res.correct).toBe(res.total);
      expect(res.total).toBe(2 + 4 + 4 + 3 + 2 + 2);
    }
  });

  it("wrong answers are flagged and unanswered items count wrong", () => {
    const res = checkAnswers(form, key, { "0": ["nope"], "3": [{ v: false }] });
    expect(res.correct).toBe(0);
    expect(res.items["0"]).toEqual([false, false]);
    expect(res.items["3"]).toEqual([false, false, false]);
  });

  it("attemptOrder: permutation, deterministic, never identity, fresh on retry and per student", () => {
    for (let n = 2; n <= 8; n++) {
      const o = attemptOrder(n, seedA, "x");
      expect([...o].sort((a, b) => a - b)).toEqual(Array.from({ length: n }, (_, i) => i));
      expect(o.every((v, i) => v === i)).toBe(false);
      expect(attemptOrder(n, seedA, "x")).toEqual(o);
    }
    const seen = new Set([1, 2, 3, 4, 5, 6].map((attempt) => attemptOrder(6, { ...seedA, attempt }, "x").join()));
    expect(seen.size).toBeGreaterThan(3);
    expect(attemptOrder(6, { ...seedA, studentId: "stu-2" }, "x").join()).not.toBe(attemptOrder(6, seedA, "x").join());
    expect(attemptOrder(1, seedA, "x")).toEqual([0]);
  });

  it("progress counts answered units and ignores blanks", () => {
    expect(worksheetProgress(form, {})).toEqual({ answered: 0, total: 2 + 4 + 1 + 3 + 2 + 2 + 1 });
    const p = worksheetProgress(form, { "0": ["a", "  "], "2": [0, 1, 2, 3], "3": [{ v: false }] });
    expect(p.answered).toBe(3);
  });

  it("renders readable text and review rows", () => {
    const text = answersToText(form, { "0": ["glory", ""], "3": [{ v: false, fix: "It is silent no more" }] });
    expect(text).toContain("1. Fill in the blanks");
    expect(text).toContain("[glory]");
    expect(text).toContain("Corrected: It is silent no more");
    const rows = activityRows(form.activities[3], [{ v: true }], key["3"], [true, false, false]);
    expect(rows[0]).toMatchObject({ answer: "True", key: "True", ok: true });
    expect(rows[1].key).toBe("False");
  });
});
