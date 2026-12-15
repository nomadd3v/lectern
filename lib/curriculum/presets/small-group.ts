import type { CurriculumPreset } from "./types.ts";

/** Small group / discussion guide: facilitator-led, conversation first, little written work. */
export const smallGroup: CurriculumPreset = {
  key: "small-group",
  label: "Small group / discussion guide",
  summary: "Facilitator-led. Conversation, scripture and prayer; light writing.",
  audience: "a mixed-age adult small group meeting in a home or church room, led by a volunteer facilitator",
  ageBand: "adult",
  readingLevel: "plain everyday adult; no technical terms without a short gloss",
  tone: "warm, inviting, conversational; makes space for every voice",
  learnerNoun: "group members",
  quiz: {
    questionCount: 5,
    questionTypes: ["multiple_choice", "true_false"],
    trueFalseShare: 0.3,
    optionCount: 3,
    difficulty: "easy: a friendly check, not a test",
    focus: "the main idea and what it asks of us",
    avoid: "dates, minor names, anecdotes, or page furniture",
    quizletCount: 3,
  },
  worksheet: {
    activities: [
      { type: "discussion", items: 6 },
      { type: "scripture_lookup", items: 3 },
      { type: "true_false", items: 4 },
      { type: "case_study", items: 1 },
      { type: "application", items: 2 },
      { type: "memory_verse", items: 1 },
      { type: "prayer", items: 2 },
    ],
    length: "short",
    essayWords: 0,
    guidance:
      "Open with an easy icebreaker-style discussion question. Order discussion questions from observation to meaning to application. Add a short facilitator tip in the intro. Nothing should require writing more than a sentence.",
    leaderRead: false,
  },
  include: { scriptureLookups: true, memoryVerse: true, discussion: true, prayer: true },
};
