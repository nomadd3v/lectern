// Unit tests for quiz shuffle.
import { describe, expect, it } from "vitest";
import { attemptOrder, isPinnedOption, shuffleQuiz } from "./quiz-shuffle.ts";

const mk = (id: string, labels: string[]) => ({
  id,
  options: labels.map((l, i) => ({ id: `${id}-o${i}`, label: l })),
});
const qs = [
  mk("q1", ["A", "B", "C", "All of the above"]),
  mk("q2", ["w", "x", "y", "z"]),
  mk("q3", ["True", "False"]),
  mk("q4", ["1", "2", "3", "None of the above"]),
  mk("q5", ["p", "q", "r", "Both p and q"]),
];
const o = { studentId: "stu-1", quizId: "quiz-1", enabled: true };
const sig = (r: typeof qs) => JSON.stringify(r.map((q) => [q.id, q.options.map((x) => x.id)]));

describe("quiz shuffle", () => {
  it("is deterministic for the same student, quiz and attempt", () => {
    expect(sig(shuffleQuiz(qs, { ...o, attempt: 2 }))).toBe(sig(shuffleQuiz(qs, { ...o, attempt: 2 })));
  });
  it("differs between consecutive attempts and between students", () => {
    for (let a = 1; a < 8; a++) {
      expect(sig(shuffleQuiz(qs, { ...o, attempt: a }))).not.toBe(sig(shuffleQuiz(qs, { ...o, attempt: a + 1 })));
      expect(attemptOrder(5, "s:q", a)).not.toEqual(attemptOrder(5, "s:q", a + 1));
    }
    expect(sig(shuffleQuiz(qs, { ...o, attempt: 1 }))).not.toBe(sig(shuffleQuiz(qs, { ...o, studentId: "stu-2", attempt: 1 })));
  });
  it("is a permutation: nothing lost or duplicated", () => {
    const r = shuffleQuiz(qs, { ...o, attempt: 3 });
    expect(r.map((q) => q.id).sort()).toEqual(qs.map((q) => q.id).sort());
    for (const q of r) {
      const orig = qs.find((x) => x.id === q.id)!;
      expect(q.options.map((x) => x.id).sort()).toEqual(orig.options.map((x) => x.id).sort());
    }
  });
  it("pins All/None of the above and Both options last", () => {
    for (let a = 1; a <= 6; a++) {
      const r = shuffleQuiz(qs, { ...o, attempt: a });
      for (const id of ["q1", "q4", "q5"]) {
        const q = r.find((x) => x.id === id)!;
        expect(isPinnedOption(q.options[q.options.length - 1].label)).toBe(true);
      }
    }
  });
  it("is the authored order when disabled", () => {
    expect(shuffleQuiz(qs, { ...o, attempt: 4, enabled: false })).toBe(qs);
  });
  it("handles 0/1 items", () => {
    expect(attemptOrder(0, "s", 3)).toEqual([]);
    expect(attemptOrder(1, "s", 3)).toEqual([0]);
  });
});
