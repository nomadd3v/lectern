/**
 * Course teacher line. When a course has a recorded lecturer different from the instructor
 * (courses.lecturer_name, migration 053; OT Survey), show both, clearly labelled. Otherwise the
 * plain instructor name, exactly as before.
 */
export function lecturerParts(
  lecturerName: string | null | undefined,
  instructorName: string | null | undefined
): { lecturer: string; instructor: string } | null {
  const l = lecturerName?.trim();
  if (!l) return null;
  return { lecturer: l, instructor: instructorName?.trim() || "your instructor" };
}

/** Compact one-line text form (kickers, list subtitles). */
export function teacherLine(
  lecturerName: string | null | undefined,
  instructorName: string | null | undefined
): string | undefined {
  const p = lecturerParts(lecturerName, instructorName);
  if (!p) return instructorName ?? undefined;
  return `Lectures: ${p.lecturer} · Instructor: ${p.instructor}`;
}
