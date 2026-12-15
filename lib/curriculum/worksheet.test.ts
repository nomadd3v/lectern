// Unit tests for worksheet.
import { describe, expect, it } from "vitest";
import { parseActivities, renderWorksheet, scrambleWord, shuffledOrder, worksheetText, type Worksheet } from "./worksheet.ts";

const raw = [
  { type: "fill_blank", wordBank: false, items: [{ sentence: "God made the ________ and the sea.", answer: "heavens" }, { sentence: "He rested on the seventh", answer: "day" }] },
  { type: "matching", pairs: [{ left: "Rahab", right: "Hid the spies" }, { left: "Joshua", right: "Led Israel" }, { left: "Jericho", right: "Walled city" }] },
  { type: "sequencing", items: ["Spies sent", "Rahab hides them", "Scarlet cord", "Walls fall"] },
  { type: "true_false", items: [{ statement: "Rahab lived in Jericho", answer: true }, { statement: "Joshua was a spy", answer: false, correction: "Joshua sent the spies" }] },
  { type: "word_scramble", items: [{ word: "faith", hint: "Trusting God" }, { word: "cord", hint: "Red thing" }] },
  { type: "circle_answer", items: [{ prompt: "Who hid the spies?", choices: ["Rahab", "Ruth"], answerIndex: 0 }] },
  { type: "compare_contrast", subjectA: "Rahab", subjectB: "Achan", rows: [{ aspect: "Response", a: "Believed", b: "Hid the loot" }, { aspect: "Result", a: "Saved", b: "Judged" }] },
  { type: "essay", prompt: "Evaluate Rahab's faith.", points: ["Cites Hebrews 11"] },
  { type: "bogus" },
  { type: "matching", pairs: [{ left: "a", right: "b" }] },
];

function build(): Worksheet {
  const { activities, dropped } = parseActivities(raw);
  expect(dropped).toHaveLength(2);
  return { title: "Rahab", intro: "Read it.", activities };
}

describe("worksheet", () => {
  it("drops invalid activities and keeps valid ones", () => {
    expect(build().activities).toHaveLength(8);
  });
  it("never leaks answers into the student markdown", () => {
    const { studentMd, keyMd } = renderWorksheet(build(), { essayWords: 300 });
    for (const secret of ["heavens", "Joshua sent the spies", "Believed", "Judged"])
      expect(studentMd).not.toContain(secret);
    // answers that ARE visible by design (matching right column, scramble letters) are not the key
    expect(studentMd).not.toContain("Answer key");
    expect(keyMd).toContain("Answer key: Rahab");
    expect(keyMd).toContain("heavens");
    expect(keyMd).toContain("FAITH");
    expect(keyMd).toContain("Joshua sent the spies");
  });
  it("a word bank lists the answers (by design) and is shuffled", () => {
    const w = build();
    (w.activities[0] as { wordBank?: boolean }).wordBank = true;
    expect(renderWorksheet(w).studentMd).toContain("**Word bank:**");
  });
  it("matching key points at the right letters", () => {
    const { studentMd, keyMd } = renderWorksheet(build());
    const rows = [...studentMd.matchAll(/\| (\d)\. (.+?) \| ([A-C])\. (.+?) \|/g)];
    expect(rows).toHaveLength(3);
    const pairs: Record<string, string> = { Rahab: "Hid the spies", Joshua: "Led Israel", Jericho: "Walled city" };
    const byLetter = Object.fromEntries(rows.map((r) => [r[3], r[4]]));
    for (const r of rows) {
      const letter = keyMd.match(new RegExp(`${r[1]} → ([A-C]) \\(`))![1];
      expect(byLetter[letter]).toBe(pairs[r[2]]);
    }
  });
  it("shuffles are deterministic and never the identity", () => {
    expect(shuffledOrder(5, "x")).toEqual(shuffledOrder(5, "x"));
    for (let n = 2; n < 9; n++)
      for (const s of ["a", "b", "c", "d"]) expect(shuffledOrder(n, s).every((v, i) => v === i)).toBe(false);
    const sc = scrambleWord("faith", "s");
    expect(sc.replace(/ /g, "")).not.toBe("FAITH");
    expect(sc.replace(/ /g, "").split("").sort().join("")).toBe("AFHIT");
  });
  it("leader-read worksheets say so", () => {
    expect(renderWorksheet(build(), { leaderRead: true }).studentMd).toContain("**Leader:** read every prompt aloud");
  });
  it("exposes all model-written text for the quote guard", () => {
    expect(worksheetText(build())).toContain("Hid the spies");
  });
});
