// Curriculum preset model. SELF-CONTAINED on purpose (no app imports): a future module
// (seminary, kids ministry, ...) can own its presets, and core import code depends only on
// this interface plus `resolvePreset` in ./index.ts. Adding or tuning a preset is a config edit.

/** Every worksheet activity type the generator and renderer understand. */
export const ACTIVITY_TYPES = [
  "short_answer",
  "fill_blank",
  "matching",
  "sequencing",
  "true_false",
  "scripture_lookup",
  "compare_contrast",
  "word_study",
  "case_study",
  "discussion",
  "application",
  "reflection",
  "memory_verse",
  "prayer",
  "essay",
  "draw_and_tell",
  "word_scramble",
  "circle_answer",
  "take_home",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export type QuizQuestionType = "multiple_choice" | "true_false";

/** One slot in a preset's worksheet plan: which activity, and how many items in it. */
export type ActivityPlanEntry = { type: ActivityType; items: number };

export interface CurriculumPreset {
  /** Stored in courses.curriculum_preset / tenants.default_curriculum_preset (check-constrained). */
  key: string;
  label: string;
  /** One line shown in the picker. */
  summary: string;

  /** Who the learners are, as the model should picture them ("adult graduate-level ministry students"). */
  audience: string;
  ageBand: string;
  /** Concrete reading-level instruction ("about 9th grade; define technical terms"). */
  readingLevel: string;
  tone: string;
  /** What to call them in headings and intros ("students", "kids"). */
  learnerNoun: string;

  quiz: {
    questionCount: number;
    questionTypes: QuizQuestionType[];
    /** 0-1 share of questions that are true/false, when true_false is allowed. */
    trueFalseShare: number;
    /** Options per multiple-choice question. */
    optionCount: 2 | 3 | 4;
    difficulty: string;
    /** What to test, in plain words. */
    focus: string;
    /** What NOT to test, in plain words (e.g. illustration trivia for adults; nothing for kids). */
    avoid: string;
    /** Ungraded comprehension checks inside a lesson. */
    quizletCount: number;
  };

  worksheet: {
    /** Ordered. Filtered by `include` below. */
    activities: ActivityPlanEntry[];
    length: "short" | "medium" | "long";
    /** Target essay length in words (essay activity only). */
    essayWords: number;
    /** Extra steering text for the generator. */
    guidance: string;
    /** Pre-readers: a leader reads every prompt aloud; no writing-heavy tasks. */
    leaderRead: boolean;
  };

  /** Toggles that remove the matching activity types from the plan when false. */
  include: {
    scriptureLookups: boolean;
    memoryVerse: boolean;
    discussion: boolean;
    prayer: boolean;
  };
}
