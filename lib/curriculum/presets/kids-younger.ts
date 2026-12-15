import type { CurriculumPreset } from "./types.ts";

/** Pre-readers: everything is read aloud by a leader or parent; no writing required of the child. */
export const kidsYounger: CurriculumPreset = {
  key: "kids-younger",
  label: "Kids younger (4-7)",
  summary: "Pre-readers. Leader reads aloud; circle, draw and say. Parent take-home.",
  audience: "children aged 4 to 7 who cannot read independently, with a leader or parent reading aloud",
  ageBand: "4-7",
  readingLevel:
    "kindergarten level read aloud: very short sentences (under 10 words), one idea each, only words a five-year-old knows",
  tone: "gentle, joyful and simple; lots of praise",
  learnerNoun: "kids",
  quiz: {
    questionCount: 4,
    questionTypes: ["multiple_choice", "true_false"],
    trueFalseShare: 0.5,
    optionCount: 2,
    difficulty: "very easy: a leader reads each question aloud; two choices only",
    focus: "the one main thing the story teaches and the key characters",
    avoid: "dates, numbers, hard names, or page furniture",
    quizletCount: 3,
  },
  worksheet: {
    activities: [
      { type: "circle_answer", items: 4 },
      { type: "matching", items: 3 },
      { type: "sequencing", items: 3 },
      { type: "memory_verse", items: 1 },
      { type: "draw_and_tell", items: 1 },
      { type: "prayer", items: 1 },
      { type: "take_home", items: 1 },
    ],
    length: "short",
    essayWords: 0,
    guidance:
      "Pre-readers: write every prompt as something the LEADER says aloud. Nothing requires the child to write or read. Use circle, point, draw, say and act-it-out tasks. Matching is 'draw a line' between a picture idea and a word the leader reads. The take-home is for the parent: a conversation starter, one at-home activity and a short prayer.",
    leaderRead: true,
  },
  include: { scriptureLookups: false, memoryVerse: true, discussion: false, prayer: true },
};
