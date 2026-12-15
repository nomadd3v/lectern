// Prompt fragments derived from a preset. Core task code composes these; it never writes
// audience-specific wording itself, so a seminary phrase can only come from the seminary preset.
import type { ActivityType, CurriculumPreset } from "./presets/types.ts";
import { worksheetPlan } from "./presets/index.ts";

/** Who we are writing for. Prepended to every generation prompt. */
export function audienceBlock(p: CurriculumPreset): string {
  return `AUDIENCE: ${p.audience} (age band: ${p.ageBand}).
READING LEVEL: ${p.readingLevel}.
TONE: ${p.tone}.
Call the learners "${p.learnerNoun}".`;
}

const SHAPES: Record<ActivityType, string> = {
  short_answer: `{"type":"short_answer","items":[{"prompt":"<question>","answer":"<model answer or key points, 1-2 sentences>"}]}`,
  fill_blank: `{"type":"fill_blank","wordBank":<true|false>,"items":[{"sentence":"<sentence with one blank written as ________>","answer":"<the missing word or short phrase>"}]}`,
  matching: `{"type":"matching","pairs":[{"left":"<term, person or event>","right":"<its definition, description or matching event>"}]}  (list pairs in the CORRECT order; the app shuffles them)`,
  sequencing: `{"type":"sequencing","prompt":"<instruction>","items":["<step 1>","<step 2>",...]}  (list in the CORRECT order; the app shuffles them)`,
  true_false: `{"type":"true_false","items":[{"statement":"<statement>","answer":<true|false>,"correction":"<for false ones: the corrected statement>"}]}  (about 40% false; false statements must be clearly false per the source)`,
  scripture_lookup: `{"type":"scripture_lookup","items":[{"reference":"<Book ch:v>","prompt":"<what to find and how it connects to the lesson>","answer":"<what it says, in your own words, and the connection>"}]}  (never print the verse text)`,
  compare_contrast: `{"type":"compare_contrast","subjectA":"<name>","subjectB":"<name>","rows":[{"aspect":"<what to compare>","a":"<answer for A>","b":"<answer for B>"}]}`,
  word_study: `{"type":"word_study","term":"<key word or term from the source>","original":"<original-language or technical form, if the source gives one, else omit>","gloss":"<short gloss>","items":[{"prompt":"<question about the word>","answer":"<answer>"}]}`,
  case_study: `{"type":"case_study","scenario":"<a realistic scenario of 3-6 sentences that makes the lesson's idea concrete>","items":[{"prompt":"<question>","answer":"<what a good answer includes>"}]}`,
  discussion: `{"type":"discussion","items":[{"prompt":"<open question>","answer":"<optional facilitator note>"}]}`,
  application: `{"type":"application","items":[{"prompt":"<concrete personal application or journaling prompt>"}]}`,
  reflection: `{"type":"reflection","items":[{"prompt":"<honest personal reflection prompt>"}]}`,
  memory_verse: `{"type":"memory_verse","reference":"<Book ch:v>","text":"<the verse word for word in the KING JAMES VERSION only (no NKJV, NIV, ESV or paraphrase); omit if unsure of the exact KJV wording>","task":"<how to learn it: say it, write it, fill the gap, act it out>"}`,
  prayer: `{"type":"prayer","items":[{"prompt":"<a prayer prompt tied to the lesson>"}]}`,
  essay: `{"type":"essay","prompt":"<ONE essay prompt>","points":["<what a strong answer engages>"]}`,
  draw_and_tell: `{"type":"draw_and_tell","drawPrompt":"<what to draw>","tellPrompt":"<what to tell about the picture>","leaderNote":"<what a good answer sounds like>"}`,
  word_scramble: `{"type":"word_scramble","items":[{"word":"<ONE word, letters only, 3-14 letters, from the lesson>","hint":"<clue>"}]}  (give the word UNscrambled; the app scrambles it)`,
  circle_answer: `{"type":"circle_answer","items":[{"prompt":"<question>","choices":["<choice>","<choice>"],"answerIndex":<0-based index of the right choice>}]}`,
  take_home: `{"type":"take_home","forParent":"<2 sentences: what the child learned today>","conversation":["<question to ask at home>",...],"activity":"<one simple at-home activity>","prayer":"<short prayer to say together>"}`,
};

/** The worksheet instructions for a preset (schema + the plan, with item counts). */
export function worksheetInstructions(p: CurriculumPreset): string {
  const plan = worksheetPlan(p);
  const lines = plan.map((a, i) => `${i + 1}. ${a.type}, ${a.items} item${a.items === 1 ? "" : "s"}: ${SHAPES[a.type]}`);
  return `Write a worksheet of mixed activities for people who have read or studied this source.
${audienceBlock(p)}
Schema: {"title": "<worksheet title naming the source and chapter>", "intro": "<1-2 sentences in the right voice: what to read and how to use the worksheet>", "activities": [<activity>, ...]}
Produce EXACTLY these activities, in this order, with this many items each. If one genuinely cannot be built from this source (for example sequencing for a source with no order), replace it with the closest type from the list and say nothing about it:
${lines.join("\n")}
LENGTH: ${p.worksheet.length} worksheet. ${p.worksheet.guidance}
${p.worksheet.leaderRead ? "Every prompt will be read aloud by a leader; write them to be spoken.\n" : ""}ANSWERS: the "answer" fields are an instructor key shown only to staff. Make them accurate to the source. Questions and activities must stand alone and never include their own answers.
Do not summarise the source.`;
}
