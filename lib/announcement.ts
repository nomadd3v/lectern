/**
 * One-time restructure announcement: who gets it. Pure (no I/O) so every rule is unit-tested
 * (lib/announcement.test.ts). Senders: scripts/send-restructure-announcement.ts and lib/announcement-send.ts.
 */

/** Recorded in announcement_sends.announcement; also the value ANNOUNCE_CONFIRM must equal. */
export const ANNOUNCEMENT_KEY = "restructure-2026-12";

/** Never emailed, whatever list he is on (owner instruction). */
export const NEVER_EMAIL = ["mark@example.test"] as const;

export type Source = "student" | "applicant" | "info_lead";
export const SOURCE_ORDER: readonly Source[] = ["student", "applicant", "info_lead"];

export type InfoLeadRow = { email: string | null; fullName: string | null };
export type ApplicationRow = { email: string | null; fullName: string | null; status: string };
export type ProfileRow = {
  id: string;
  email: string | null;
  fullName: string | null;
  role: string;
  status: string;
  /** profiles.archived_at (migration 050); an archived person is never mailed. */
  archivedAt?: string | null;
};
export type EnrollmentRow = { studentId: string; status: string };

export type Recipient = { email: string; fullName: string; source: Source };

export type SelectionInput = {
  infoLeads: InfoLeadRow[];
  applications: ApplicationRow[];
  profiles: ProfileRow[];
  enrollments: EnrollmentRow[];
  /** email_suppressions for the tenant (any case). */
  suppressed: Iterable<string>;
};

const norm = (e: string | null | undefined): string => (e ?? "").trim().toLowerCase();

/** Throwaway, demo and hard-excluded addresses. */
export function isExcludedAddress(email: string): boolean {
  const e = norm(email);
  if (!e || !e.includes("@")) return true;
  if ((NEVER_EMAIL as readonly string[]).includes(e)) return true;
  if (/^lms-[^@]*-test@example\.test$/.test(e)) return true;
  if (e.endsWith("@demo.example.test")) return true;
  return false;
}

/**
 * Recipients, deduplicated by lower-cased email, each tagged with its highest-priority source
 * (student, then applicant, then info lead).
 *
 * Included: info-form leads, applicants (draft, submitted or accepted), approved students.
 * Excluded everywhere: suppressed/unsubscribed; any staff profile (admin or instructor, any
 * status); archived profiles (archived_at set); students whose enrolments are ALL dropped (the owners speak to them in person);
 * rejected applicants (a "now open to more students" note is not for someone we declined);
 * mark@example.test; lms-*user@example.test; @demo.example.test.
 */
export function selectRecipients(input: SelectionInput): Recipient[] {
  const suppressed = new Set([...input.suppressed].map(norm));

  const staff = new Set<string>();
  for (const p of input.profiles) if (p.role !== "student") staff.add(norm(p.email));
  // Archived profiles (any role) are blocked outright, even if the address also applied or asked.
  const archived = new Set<string>();
  for (const p of input.profiles) if (p.archivedAt) archived.add(norm(p.email));

  const enrolByStudent = new Map<string, string[]>();
  for (const e of input.enrollments) {
    enrolByStudent.set(e.studentId, [...(enrolByStudent.get(e.studentId) ?? []), e.status]);
  }
  const droppedOnly = new Set<string>();
  const dropFlagged = new Set<string>(); // emails of students we must not mail at all
  for (const p of input.profiles) {
    const sts = enrolByStudent.get(p.id) ?? [];
    if (p.role === "student" && sts.length > 0 && sts.every((s) => s === "dropped")) {
      droppedOnly.add(p.id);
      dropFlagged.add(norm(p.email));
    }
  }

  const blocked = (email: string): boolean =>
    isExcludedAddress(email) || suppressed.has(email) || staff.has(email) || archived.has(email) || dropFlagged.has(email);

  const out = new Map<string, Recipient>();
  const add = (rawEmail: string | null, fullName: string | null, source: Source): void => {
    const email = norm(rawEmail);
    if (!email || blocked(email)) return;
    const prior = out.get(email);
    if (prior && SOURCE_ORDER.indexOf(prior.source) <= SOURCE_ORDER.indexOf(source)) {
      if (!prior.fullName && fullName) prior.fullName = fullName;
      return;
    }
    out.set(email, { email, fullName: (fullName ?? prior?.fullName ?? "").trim(), source });
  };

  for (const p of input.profiles) {
    if (p.role === "student" && p.status === "approved" && !droppedOnly.has(p.id)) {
      add(p.email, p.fullName, "student");
    }
  }
  for (const a of input.applications) {
    if (a.status === "rejected") continue;
    add(a.email, a.fullName, "applicant");
  }
  for (const l of input.infoLeads) add(l.email, l.fullName, "info_lead");

  return [...out.values()].sort(
    (a, b) =>
      SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source) || a.email.localeCompare(b.email)
  );
}

export function groupBySource(rs: Recipient[]): Record<Source, Recipient[]> {
  return {
    student: rs.filter((r) => r.source === "student"),
    applicant: rs.filter((r) => r.source === "applicant"),
    info_lead: rs.filter((r) => r.source === "info_lead"),
  };
}

/** Both the flag and the env guard are required to send; anything else is a dry run. */
export function sendAllowed(argv: readonly string[], env: Record<string, string | undefined>): boolean {
  return argv.includes("--send") && env.ANNOUNCE_CONFIRM === ANNOUNCEMENT_KEY;
}

/** Split free text (commas, whitespace, newlines) into unique lower-cased addresses. */
export function parseSkipList(raw: string): string[] {
  return [...new Set(raw.split(/[\s,;]+/).map(norm).filter(Boolean))];
}

/** Drop the skip addresses from the recipients; `matched` lists only those that were present. */
export function applySkip(
  recipients: Recipient[],
  skip: readonly string[]
): { kept: Recipient[]; matched: string[] } {
  const s = new Set(skip.map(norm));
  const matched = recipients.filter((r) => s.has(r.email)).map((r) => r.email);
  return { kept: recipients.filter((r) => !s.has(r.email)), matched };
}
