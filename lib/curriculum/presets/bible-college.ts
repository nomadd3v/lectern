import type { CurriculumPreset } from "./types.ts";

/** Adult study / Bible college: the default when nothing else is chosen. */
export const bibleCollege: CurriculumPreset = {
  key: "bible-college",
  label: "Adult Bible study",
  summary: "Adult learners, clear and practical, mixed activities and a short essay.",
  audience: "adult learners in a Bible college or adult study class, mostly lay people and volunteer leaders",
  ageBand: "adult",
  readingLevel: "plain college level; explain any technical term the first time it appears",
  tone: "clear, encouraging and practical",
  learnerNoun: "students",
  quiz: {
    questionCount: 8,
    questionTypes: ["multiple_choice", "true_false"],
    trueFalseShare: 0.2,
    optionCount: 4,
    difficulty: "moderate: tests understanding of the main ideas, not trivia",
    focus: "the main points, key terms and how the lesson applies",
    avoid: "dates, names met only in illustrations, anecdotes, or page furniture",
    quizletCount: 5,
  },
  worksheet: {
    activities: [
      { type: "fill_blank", items: 5 },
      { type: "matching", items: 5 },
      { type: "short_answer", items: 4 },
      { type: "scripture_lookup", items: 3 },
      { type: "true_false", items: 4 },
      { type: "discussion", items: 3 },
      { type: "application", items: 2 },
      { type: "prayer", items: 1 },
      { type: "essay", items: 1 },
    ],
    length: "medium",
    essayWords: 400,
    guidance: "Mix recall with application. Keep every activity short enough to finish in one sitting.",
    leaderRead: false,
  },
  include: { scriptureLookups: true, memoryVerse: false, discussion: true, prayer: true },
};
