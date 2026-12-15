// Library module: kids older.
import type { CurriculumPreset } from "./types.ts";

export const kidsOlder: CurriculumPreset = {
  key: "kids-older",
  label: "Kids older (8-12)",
  summary: "Ages 8-12. Games, puzzles and short writing.",
  audience: "children aged 8 to 12 in Sunday school or kids ministry",
  ageBand: "8-12",
  readingLevel: "about 3rd to 5th grade; short sentences, simple words, define any church word in kid terms",
  tone: "warm, playful and encouraging; celebrates effort",
  learnerNoun: "kids",
  quiz: {
    questionCount: 5,
    questionTypes: ["multiple_choice", "true_false"],
    trueFalseShare: 0.4,
    optionCount: 3,
    difficulty: "easy: confidence-building, one clear right answer",
    focus: "who, what and why of the story or lesson, and the one big idea",
    avoid: "dates, hard names, or page furniture",
    quizletCount: 3,
  },
  worksheet: {
    activities: [
      { type: "fill_blank", items: 5 },
      { type: "word_scramble", items: 5 },
      { type: "matching", items: 5 },
      { type: "circle_answer", items: 4 },
      { type: "sequencing", items: 5 },
      { type: "memory_verse", items: 1 },
      { type: "draw_and_tell", items: 1 },
      { type: "short_answer", items: 2 },
      { type: "prayer", items: 1 },
      { type: "take_home", items: 1 },
    ],
    length: "medium",
    essayWords: 0,
    guidance:
      "Make it feel like a game. Fill-in-the-blank sentences come with a word bank. Never use a long reading passage; keep sentences under 15 words.",
    leaderRead: false,
  },
  include: { scriptureLookups: false, memoryVerse: true, discussion: false, prayer: true },
};
