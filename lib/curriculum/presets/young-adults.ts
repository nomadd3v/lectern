// Library module: young adults.
import type { CurriculumPreset } from "./types.ts";

export const youngAdults: CurriculumPreset = {
  key: "young-adults",
  label: "Young adults",
  summary: "Ages 18-30. Real-life scenarios, honest questions, journaling.",
  audience: "young adults aged about 18 to 30: college students and early-career people, many with real doubts",
  ageBand: "18-30",
  readingLevel: "conversational adult level; no jargon without a plain-words gloss",
  tone: "honest, direct and unpreachy; takes hard questions seriously",
  learnerNoun: "participants",
  quiz: {
    questionCount: 6,
    questionTypes: ["multiple_choice", "true_false"],
    trueFalseShare: 0.3,
    optionCount: 4,
    difficulty: "moderate: understanding and application over recall",
    focus: "the big ideas and what they mean for everyday life",
    avoid: "dates, minor names, anecdotes, or page furniture",
    quizletCount: 4,
  },
  worksheet: {
    activities: [
      { type: "true_false", items: 5 },
      { type: "case_study", items: 1 },
      { type: "scripture_lookup", items: 2 },
      { type: "compare_contrast", items: 1 },
      { type: "short_answer", items: 3 },
      { type: "discussion", items: 3 },
      { type: "application", items: 3 },
      { type: "prayer", items: 1 },
    ],
    length: "medium",
    essayWords: 250,
    guidance:
      "Use scenarios from work, school, relationships, money and social media. Include a prompt that invites an honest doubt or objection.",
    leaderRead: false,
  },
  include: { scriptureLookups: true, memoryVerse: false, discussion: true, prayer: true },
};
