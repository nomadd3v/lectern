import { priceSummary } from "@/lib/pricing";
/**
 * Seminary application questionnaire (ADR-011) — the client's 2026-07-22 spec.
 *
 * Single source of truth for the CHURN-PRONE questionnaire that lives in the
 * `applications.answers` JSONB blob. Both the applicant form
 * (components/application-form.tsx) and the admissions review
 * (app/(app)/admin/applications/[id]) render from these definitions, so a field
 * add/rename/remove (e.g. wording edits) is a ONE-FILE change with no migration.
 *
 * product review covered every field (2026-12-03). REQUIRED to submit: first name, last
 * name, email, date of birth, address, city, state, ZIP, mobile phone, enrollment
 * type, the agreement checkboxes and the e-signature. Everything else is
 * optional. References and Emergency Contact were removed.
 *
 * NOT defined here (handled explicitly by the form + stored in typed columns or
 * dedicated answer keys): full name + email (typed columns), education level
 * (typed column), the diploma/GED upload (`answers.diplomaPath`), the
 * agreement checkboxes (`answers.agreements`), and the e-signature
 * (`answers.signature`). See ADR-011.
 */

export type FieldType =
  | "text"
  | "textarea"
  | "tel"
  | "date"
  | "select"
  | "checkboxes"
  | "yesno";

export type FieldDef = {
  /** Key under `answers` (for `checkboxes`, value is a string[]). */
  key: string;
  label: string;
  type: FieldType;
  /** Needed to submit. Enforced by `missingRequiredAnswers`. */
  required?: boolean;
  optional?: boolean; // label hint only
  options?: readonly string[];
  placeholder?: string;
  help?: string;
};

export type SectionDef = {
  id: string;
  title: string;
  description?: string;
  fields: readonly FieldDef[];
};

export const MINISTRY_CALLINGS = [
  "Pastoral Ministry",
  "Missions",
  "Evangelism",
  "Church Planting",
  "Children's Ministry",
  "Youth Ministry",
  "Worship Ministry",
  "Prayer Ministry",
  "Leadership",
  "Other",
] as const;

/**
 * How the applicant expects to take part. Non-binding: the tier (Live or Recorded) is chosen
 * and paid for per course on /billing. There is no audit option. Applications stored before
 * 2026-12-08 may still hold the old "For credit" / "Audit only" values; they are only displayed.
 */
export const ENROLLMENT_TYPES = [
  "Live: in the room or on Zoom (begins March 2027)",
  "Recorded: watch on my own schedule (start today)",
  "Not sure yet",
] as const;

/** Education level is a TYPED column; this maps its stored value → label. */
export const EDUCATION_LEVEL_LABELS: Record<string, string> = {
  high_school: "High School Diploma",
  ged: "GED",
  associate: "Associate Degree",
  bachelor: "Bachelor's Degree",
  master: "Master's Degree",
  doctorate: "Doctorate",
};

/**
 * "How did you hear about us?" (applications.heard_about, migration 040). Keys
 * mirror the CHECK constraint; values are the labels shown on /apply.
 */
export const HEARD_ABOUT_LABELS = {
  facebook_instagram: "Facebook or Instagram",
  google: "Google search",
  church_service: "An Example service or announcement",
  friend_family: "A friend or family member",
  mark_substack: "Instructor's Substack (retired)",
  other: "Other",
} as const;

export type HeardAbout = keyof typeof HEARD_ABOUT_LABELS;

/** Kept for existing rows + the CHECK constraint, hidden from /apply
 *. */
export const RETIRED_HEARD_ABOUT: ReadonlySet<string> = new Set(["mark_substack"]);
export const HEARD_ABOUT_VALUES = Object.keys(HEARD_ABOUT_LABELS) as [
  HeardAbout,
  ...HeardAbout[],
];

/** The questionnaire sections stored in `answers`. */
export const APPLICATION_SECTIONS: readonly SectionDef[] = [
  {
    id: "personal",
    title: "Personal Information",
    fields: [
      { key: "preferredName", label: "Preferred Name", type: "text", optional: true },
      { key: "dob", label: "Date of Birth", type: "date", required: true },
      { key: "address", label: "Address", type: "text", required: true },
      { key: "city", label: "City", type: "text", required: true },
      { key: "state", label: "State", type: "text", required: true },
      { key: "zip", label: "ZIP", type: "text", required: true },
      { key: "phone", label: "Mobile Phone", type: "tel", required: true },
    ],
  },
  {
    // Nothing here is required. An applicant between
    // churches, or newly moved, should not be stopped at the door — and the
    // fields carry NO "(optional)" hint either, so the section reads as a
    // normal part of the form rather than as skippable.
    id: "church",
    title: "Church Information",
    fields: [
      { key: "currentChurch", label: "Current Church", type: "text" },
      { key: "churchCityState", label: "Church City & State", type: "text" },
      { key: "pastorName", label: "Pastor's Name", type: "text" },
      { key: "pastorContact", label: "Pastor's Email / Phone", type: "text" },
      { key: "lengthAttended", label: "How long have you attended your current church?", type: "text" },
      { key: "currentlyServing", label: "Are you currently serving? If yes, in what ministry?", type: "text" },
    ],
  },
  {
    // Enrollment intent (the client, 2026-09-06). These two answers no longer SET
    // the price — the $25/mo discount is an office decision recorded on
    // lectern.student_billing (migration 034), because a self-reported
    // "I'm an Member" can't be allowed to buy a discount, and because
    // eldership was never expressible here. They remain as intake: an admin
    // reads them on the application and classifies the student accordingly.
    id: "enrollment",
    title: "Enrollment",
    description: "How do you plan to take part?",
    fields: [
      {
        key: "enrollmentType",
        label: "I want to enroll",
        type: "select",
        required: true,
        options: ENROLLMENT_TYPES,
      },
      {
        key: "churchMember",
        label: "Are you a member of Example Church (Anytown)?",
        type: "yesno",
      },
    ],
  },
  {
    id: "calling",
    title: "Ministry Calling",
    description: "What best describes the ministry God is calling you toward? (Check all that apply)",
    fields: [
      { key: "ministryCalling", label: "Ministry calling", type: "checkboxes", options: MINISTRY_CALLINGS },
      { key: "ministryCallingOther", label: "Other (please describe)", type: "text", optional: true },
    ],
  },
  {
    id: "spiritual",
    title: "Spiritual Background",
    fields: [
      { key: "testimony", label: "Briefly share your testimony (100–300 words)", type: "textarea" },
      { key: "salvationDate", label: "When did you become a follower of Christ?", type: "text" },
      { key: "waterBaptized", label: "Have you been water baptized?", type: "yesno" },
      { key: "whyExample", label: "Briefly describe why you want to attend Example Seminary.", type: "textarea" },
    ],
  },
  {
    id: "education",
    title: "Education",
    description:
      "Optional. Your highest education level is collected below. No diploma is required.",
    fields: [
      { key: "schoolName", label: "School or program (optional)", type: "text" },
      { key: "graduationYear", label: "Year completed (optional)", type: "text" },
    ],
  },
  {
    id: "character",
    title: "Character & Conduct",
    fields: [
      { key: "attendedBibleCollege", label: "Have you ever attended a Bible college or seminary?", type: "yesno" },
      { key: "removedFromMinistry", label: "Have you ever been removed from a ministry position?", type: "yesno" },
      { key: "removedExplanation", label: "If yes, please explain.", type: "textarea", optional: true },
      { key: "anythingElse", label: "Is there anything we should know that may affect your participation?", type: "textarea", optional: true },
    ],
  },
  {
    id: "essay",
    title: "Calling Essay",
    description:
      "In 300–500 words, describe God's calling on your life and how you believe Example Seminary will help prepare you for that calling.",
    fields: [
      { key: "essay", label: "Your calling essay (300–500 words)", type: "textarea" },
    ],
  },
] as const;

/**
 * References were REMOVED from the questionnaire. Old
 * applications still hold these keys in `answers`, so admissions review shows
 * them read-only (never asked of new applicants, never rendered on the form).
 */
export const LEGACY_REFERENCE_FIELDS: readonly FieldDef[] = [
  { key: "pastoralRefName", label: "Pastoral Reference: Name", type: "text" },
  { key: "pastoralRefChurch", label: "Pastoral Reference: Church", type: "text" },
  { key: "pastoralRefEmail", label: "Pastoral Reference: Email", type: "text" },
  { key: "pastoralRefPhone", label: "Pastoral Reference: Phone", type: "tel" },
  { key: "personalRefName", label: "Personal Reference: Name", type: "text" },
  { key: "personalRefRelationship", label: "Personal Reference: Relationship", type: "text" },
  { key: "personalRefEmail", label: "Personal Reference: Email", type: "text" },
  { key: "personalRefPhone", label: "Personal Reference: Phone", type: "tel" },
];

/**
 * Emergency Contact was REMOVED.
 * Old answers stay in `answers` and show read-only in admin review.
 */
export const LEGACY_EMERGENCY_FIELDS: readonly FieldDef[] = [
  { key: "emergencyName", label: "Emergency Contact: Name", type: "text" },
  { key: "emergencyRelationship", label: "Emergency Contact: Relationship", type: "text" },
  { key: "emergencyPhone", label: "Emergency Contact: Phone", type: "tel" },
];

function storedAnswers(
  fields: readonly FieldDef[],
  answers: Record<string, unknown>
): { field: FieldDef; value: string }[] {
  return fields.flatMap((field) => {
    const v = answers[field.key];
    return typeof v === "string" && v.trim() !== "" ? [{ field, value: v }] : [];
  });
}

/** Legacy reference fields that actually have a stored answer. */
export function legacyReferenceAnswers(answers: Record<string, unknown>) {
  return storedAnswers(LEGACY_REFERENCE_FIELDS, answers);
}

/** Legacy emergency contact fields that actually have a stored answer. */
export function legacyEmergencyAnswers(answers: Record<string, unknown>) {
  return storedAnswers(LEGACY_EMERGENCY_FIELDS, answers);
}

/**
 * THE shared required-answers rule. Used by the form (to list what is missing)
 * and by every server submit path (submitApplication, amendApplication, and any
 * later capability-based submit). Returns the required questionnaire fields
 * that are blank, in form order. Whitespace-only counts as blank.
 */
export function missingRequiredAnswers(answers: Record<string, unknown>): FieldDef[] {
  return APPLICATION_SECTIONS.flatMap((s) => s.fields).filter((f) => {
    if (!f.required) return false;
    const v = answers[f.key];
    if (Array.isArray(v)) return v.length === 0;
    return typeof v !== "string" || v.trim() === "";
  });
}

/** Server-side wrapper: a user-facing error string, or null when nothing is missing. */
export function requiredAnswersError(answers: Record<string, unknown>): string | null {
  const missing = missingRequiredAnswers(answers);
  if (missing.length === 0) return null;
  return `Please fill in: ${missing.map((f) => f.label).join(", ")}`;
}

/** Render one stored answer for display; "Not provided" when empty or malformed. */
export function formatAnswer(field: FieldDef, raw: unknown): string {
  if (field.type === "yesno") {
    if (raw === "yes") return "Yes";
    if (raw === "no") return "No";
    return "Not provided";
  }
  if (field.type === "checkboxes") {
    const items = Array.isArray(raw)
      ? raw.filter((v): v is string => typeof v === "string" && v.trim() !== "")
      : [];
    return items.length > 0 ? items.join(", ") : "Not provided";
  }
  if (typeof raw === "string" && raw.trim() !== "") return raw;
  return "Not provided";
}

/**
 * Documents an applicant can submit LATER. A diploma or GED is NO LONGER required or asked for
 * (owner decision 2026-12-08); old uploads under `answers.diplomaPath` are still readable on
 * the admin page. Originally: The rule is
 * "anything that should be readily available is required" — you can answer for
 * your own address, church, or references from memory at an open house, but you
 * cannot produce a diploma from your phone. So these two do not block
 * submission: the application is accepted and reviewed without them, and only
 * ENROLLMENT is gated on them. A follow-up email goes out automatically on
 * submit, and admissions can re-request manually (wrong file, unreadable scan).
 *
 * Keyed by the `answers` key that holds the uploaded path.
 */
export const DEFERRABLE_DOCS = [{ key: "transcriptPath", label: "Transcript" }] as const;

/** Deferrable docs still outstanding. Empty = nothing blocking enrollment. */
export function missingDocuments(
  answers: Record<string, unknown>
): { key: string; label: string }[] {
  return DEFERRABLE_DOCS.filter((doc) => {
    const value = answers[doc.key];
    return typeof value !== "string" || value.trim() === "";
  }).map((doc) => ({ key: doc.key, label: doc.label }));
}

/**
 * The transcript is optional in the ordinary sense — plenty of applicants will
 * never have one — so its absence is not chased. Only these block enrollment.
 */
export function missingRequiredDocuments(
  answers: Record<string, unknown>
): { key: string; label: string }[] {
  return missingDocuments(answers).filter((doc) => doc.key !== "transcriptPath");
}

/** Agreement checkboxes (stored under `answers.agreements`, all must be true). */
export const APPLICATION_AGREEMENTS = [
  {
    key: "commitment",
    label:
      "I understand that Example Seminary is a seminary-level program requiring one two-hour live class each week (from March 2027 in the room or on Zoom; until then, the recording) plus 2–4 hours of reading. I am prepared to make this commitment.",
  },
  {
    key: "statementOfFaith",
    label:
      "I have read the Example Church Statement of Faith and can study within this doctrinal framework.",
    // Applicants were affirming a document the LMS never showed them.
    link: { href: "/what-we-believe", text: "Read the Statement of Faith" },
  },
  {
    key: "certify",
    label: "I certify the information provided is true and complete.",
  },
  {
    key: "admissionsDecision",
    label:
      "I understand that acceptance into Example Seminary is determined by the admissions team.",
  },
  {
    key: "noGuarantee",
    label:
      "I understand that submitting this application does not guarantee admission.",
  },
] as const;

/**
 * Tuition terms acknowledgment. Payment is NOT collected during the application:
 * applicants are vetted and accepted first, then pay per course on /billing. This is an
 * ACKNOWLEDGMENT only, rendered as its own section just before the signature and stored
 * under `answers.agreements.tuitionTerms` (a NEW key, 2026-12-08).
 */
export const TUITION_TERMS = {
  key: "tuitionTerms",
  heading: "Tuition",
  body:
    "Each course is " + priceSummary("recorded") + " if you take it Recorded, which you can start today. " +
    "Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom) at " + priceSummary("live") + ". Each payment " +
    "unlocks the next four weeks of lessons. There is no registration fee. Every fee is " +
    "non-refundable, including installments already paid. Live classes are recorded, and " +
    "your questions and comments appear in the recording. You will not be charged now.",
  label:
    "I understand the tuition terms above, including that every fee is non-refundable, and that live classes are recorded with my questions and comments in the recording.",
} as const;

/**
 * LEGACY. Applicants before 2026-12-08 ticked this under `answers.agreements.registrationFee`
 * (a $99 yearly registration fee and $240 per course). It is no longer asked, but the admin
 * page keeps showing this exact label beside their old tick, so rewording the new terms never
 * makes an old applicant look as if they agreed to them.
 */
export const LEGACY_REGISTRATION_FEE = {
  key: "registrationFee",
  label:
    "I understand that the $99 yearly registration fee and the $240 fee for each course (paid before the course starts) are required and non-refundable. (Legacy terms, accepted before 2026-12-08.)",
} as const;
