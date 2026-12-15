// Library module: youth.
import type { CurriculumPreset } from "./types.ts";

export const youth: CurriculumPreset = {
  key: "youth",
  label: "Youth (13-18)",
  summary: "Teens. Short, active, relatable, no lecture tone.",
  audience: "teenagers aged 13 to 18 in a church youth group or Bible class",
  ageBand: "13-18",
  readingLevel: "about 8th grade; short sentences, everyday words, define any church word",
  tone: "upbeat, respectful and real; never talks down; light humour is fine",
  learnerNoun: "students",
  quiz: {
    questionCount: 6,
    questionTypes: ["multiple_choice", "true_false"],
    trueFalseShare: 0.35,
    optionCount: 3,
    difficulty: "easy to moderate: friendly, no tricks",
    focus: "the main point of the lesson and one or two key verses",
    avoid: "dates, minor names, or page furniture",
    quizletCount: 4,
  },
  worksheet: {
    activities: [
      { type: "true_false", items: 5 },
      { type: "matching", items: 5 },
      { type: "fill_blank", items: 4 },
      { type: "scripture_lookup", items: 2 },
      { type: "case_study", items: 1 },
      { type: "discussion", items: 3 },
      { type: "memory_verse", items: 1 },
      { type: "application", items: 2 },
      { type: "prayer", items: 1 },
    ],
    length: "medium",
    essayWords: 120,
    guidance:
      "Keep it moving: many small activities rather than a few long ones. Scenarios should be teen life (friends, school, phones, family). Application is one concrete thing to do this week.",
    leaderRead: false,
  },
  include: { scriptureLookups: true, memoryVerse: true, discussion: true, prayer: true },
};
