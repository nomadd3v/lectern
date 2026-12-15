import type { CurriculumPreset } from "./types.ts";

/** Graduate-lite, open-book, analytical. */
export const seminary: CurriculumPreset = {
  key: "seminary",
  label: "Seminary",
  summary: "Graduate-lite, open-book, analytical. Deeper worksheets with an essay.",
  audience:
    "adult ministry students in a graduate-lite seminary program (pastors, church leaders, teachers) working open-book",
  ageBand: "adult",
  readingLevel:
    "college and graduate level; technical and theological terms are expected, original-language terms may be used",
  tone: "scholarly but warm; precise, respectful of the text, willing to press for reasons",
  learnerNoun: "students",
  quiz: {
    questionCount: 8,
    questionTypes: ["multiple_choice"],
    trueFalseShare: 0,
    optionCount: 4,
    difficulty: "demanding: wrong options are plausible misreadings, answers need the argument not recall",
    focus:
      "the source's central claims, key reasons, important terms and distinctions, and how the parts of the argument connect",
    avoid: "dates, names of people met in illustrations, anecdotes, or page furniture; test the argument, not the stories used to illustrate it",
    quizletCount: 5,
  },
  worksheet: {
    activities: [
      { type: "short_answer", items: 4 },
      { type: "word_study", items: 1 },
      { type: "scripture_lookup", items: 3 },
      { type: "compare_contrast", items: 1 },
      { type: "case_study", items: 1 },
      { type: "true_false", items: 5 },
      { type: "discussion", items: 3 },
      { type: "application", items: 2 },
      { type: "reflection", items: 2 },
      { type: "essay", items: 1 },
    ],
    length: "long",
    essayWords: 700,
    guidance:
      "Make the activities analytical: ask for reasons, distinctions and counter-views. A case study should be a realistic ministry or exegetical dilemma.",
    leaderRead: false,
  },
  include: { scriptureLookups: true, memoryVerse: false, discussion: true, prayer: false },
};
