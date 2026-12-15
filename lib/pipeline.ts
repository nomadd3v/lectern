/**
 * Admissions pipeline (ADR-026): who is where, derived from existing tables. Pure (no I/O) so every
 * rule is unit-tested (lib/pipeline.test.ts). The loader is lib/pipeline-data.ts. Stage is DERIVED,
 * never stored; one row per person, keyed by lower(trim(email)).
 */
import { TRACKED_LINKS } from "@/lib/tracked-links";

export type Stage =
  | "asked" | "started" | "applied" | "accepted" | "paid" | "enrolled" | "signed_up" | "dropped" | "archived";

/** Chip / sort order: the funnel left to right, then the exits. */
export const STAGE_ORDER: readonly Stage[] = [
  "asked", "started", "applied", "accepted", "paid", "enrolled", "signed_up", "dropped", "archived",
];

export const STAGE_LABELS: Record<Stage, string> = {
  asked: "Asked for info",
  started: "Started",
  applied: "Applied",
  accepted: "Accepted",
  paid: "Paid",
  enrolled: "Enrolled",
  signed_up: "Signed up only",
  dropped: "Dropped",
  archived: "Archived",
};

export type EventKind = "contacted" | "note" | "apply_link_sent" | "lead_archived" | "lead_restored";
export type ContactChannel = "call" | "text" | "email" | "in_person" | "other";

export type PipelineInput = {
  infoRequests: { id: string; email: string | null; fullName: string | null; phone: string | null; source: string | null; createdAt: string }[];
  applications: {
    id: string; userId: string | null; email: string | null; fullName: string | null; status: string;
    source: string | null; heardAbout: string | null; phone: string | null;
    createdAt: string; quickStartAt?: string | null; submittedAt: string | null; decidedAt: string | null;
    deletedAt?: string | null;
  }[];
  profiles: { id: string; email: string | null; fullName: string | null; role: string; status: string; archivedAt: string | null; createdAt: string }[];
  enrollments: { studentId: string; status: string; createdAt: string }[];
  payments: { studentId: string; status: string; paidAt: string | null; createdAt: string; deletedAt?: string | null }[];
  dripSends: { leadKind: string; leadId: string; step: number; sentAt: string }[];
  suppressed: Iterable<string>;
  announcementSends: { email: string; sentAt: string }[];
  events: { email: string; kind: string; channel: string | null; note: string | null; occurredAt: string }[];
};

export type NextAction =
  | { kind: "restore"; label: string }
  | { kind: "archive"; label: string }
  | { kind: "open_enrollments"; label: string; href: string }
  | { kind: "enroll"; label: string; href: string }
  | { kind: "open_application"; label: string; href: string }
  | { kind: "send_apply_link"; label: string }
  | { kind: "copy_apply_link"; label: string }
  | { kind: "approve_users"; label: string; href: string };

export type NeedsYou = { reason: string; rank: number; since: string | null };

export type PipelineRow = {
  email: string;
  name: string;
  phone: string | null;
  stage: Stage;
  subLabel: string | null;
  source: string | null;
  sourceLabel: string;
  heardAbout: string | null;
  alsoAskedInfo: boolean;
  dates: {
    askedAt: string | null; startedAt: string | null; submittedAt: string | null; decidedAt: string | null;
    firstPaidAt: string | null; lastPaidAt: string | null; enrolledAt: string | null; archivedAt: string | null;
  };
  paidCount: number;
  activeEnrollments: number;
  emails: {
    finishReminderAt: string | null;
    drip: Record<1 | 2 | 3, string | null>;
    announcementAt: string | null;
    unsubscribed: boolean;
  };
  lastContact: { at: string; channel: string | null; note: string | null } | null;
  /** Only a person-to-person touch (a logged contact or a sent apply link); automatic emails do not count. */
  lastPersonalContact: { at: string; channel: string | null; note: string | null } | null;
  /** Every logged contact / apply-link send, oldest first (feeds the row timeline). */
  contacts: { at: string; channel: string | null; note: string | null; kind: string }[];
  needsYou: NeedsYou | null;
  internal: boolean;
  applicationId: string | null;
  profileId: string | null;
  infoRequestId: string | null;
  nextAction: NextAction;
};

const norm = (e: string | null | undefined): string => (e ?? "").trim().toLowerCase();
/** A usable display name: some signups store their email in full_name, so skip email-shaped values. */
const realName = (n: string | null | undefined): string => {
  const t = (n ?? "").trim();
  return t.includes("@") ? "" : t;
};
const ts = (iso: string | null | undefined): number => (iso ? Date.parse(iso) || 0 : 0);

/** Visible only with ?internal=1: staff by role, our own test, demo and smoke addresses. */
export function isInternalAddress(email: string | null | undefined, role?: string | null): boolean {
  if (role === "admin" || role === "instructor") return true;
  const e = norm(email);
  return /^lms-[^@]*@example\.test$/.test(e) || e.endsWith("@demo.example.test") || /^smoke\+/.test(e);
}

/** "fb-…" is a Meta ad; a known tracked slug shows its label; nothing is "Direct". */
export function sourceLabel(source: string | null | undefined): string {
  if (!source) return "Direct";
  if (source.startsWith("fb-")) return "Meta ad";
  const slug = source.split(":")[0];
  return TRACKED_LINKS[slug]?.label ?? slug;
}

type Contact = { at: string; channel: string | null; note: string | null };

/** Automatic emails (finish reminder, weekly drip, announcement) count as contacts. */
export function autoEmails(finishAt: string | null, drip: Record<1 | 2 | 3, string | null>, annAt: string | null): Contact[] {
  const out: Contact[] = [];
  if (finishAt) out.push({ at: finishAt, channel: "email", note: "Finish-your-application reminder (automatic)" });
  for (const n of [1, 2, 3] as const) {
    const at = drip[n];
    if (at) out.push({ at, channel: "email", note: `Week ${n} email (automatic)` });
  }
  if (annAt) out.push({ at: annAt, channel: "email", note: "Announcement (automatic)" });
  return out;
}

/** The most recent contact; on a tie the earlier entry (a manual log) wins. */
export function latestContact(list: Contact[]): Contact | null {
  let best: Contact | null = null;
  for (const c of list) if (!best || ts(c.at) > ts(best.at)) best = c;
  return best;
}

export function parseStageParam(v: string | string[] | undefined | null): Stage | null {
  const s = Array.isArray(v) ? v[0] : v;
  return (STAGE_ORDER as readonly string[]).includes(s ?? "") ? (s as Stage) : null;
}

type Person = {
  email: string;
  info: PipelineInput["infoRequests"];
  apps: PipelineInput["applications"];
  profile: PipelineInput["profiles"][number] | null;
};

export function stageOf(p: {
  profile: { status: string; archivedAt: string | null } | null;
  app: { status: string } | null;
  hasInfo: boolean;
  leadArchived: boolean;
  enrollments: { status: string }[];
  paidCount: number;
  isStudent: boolean;
}): { stage: Stage; subLabel: string | null } {
  const active = p.enrollments.filter((e) => e.status === "active").length;
  if (p.profile?.archivedAt || (!p.profile && p.leadArchived)) return { stage: "archived", subLabel: null };
  if (p.profile?.status === "rejected") return { stage: "dropped", subLabel: "Removed" };
  if (p.app?.status === "rejected") return { stage: "dropped", subLabel: "Declined" };
  if (p.enrollments.length > 0 && active === 0 && p.enrollments.every((e) => e.status === "dropped"))
    return { stage: "dropped", subLabel: "Dropped all courses" };
  if (p.profile?.status === "approved" && active > 0) return { stage: "enrolled", subLabel: null };
  if (p.paidCount > 0 && active === 0) return { stage: "paid", subLabel: null };
  if (p.app?.status === "accepted") return { stage: "accepted", subLabel: null };
  if (p.app?.status === "submitted") return { stage: "applied", subLabel: null };
  if (p.app?.status === "draft") return { stage: "started", subLabel: null };
  if (p.hasInfo) return { stage: "asked", subLabel: null };
  return { stage: "signed_up", subLabel: null };
}

export function nextActionFor(
  stage: Stage,
  row: Pick<PipelineRow, "applicationId" | "profileId" | "paidCount">
): NextAction {
  switch (stage) {
    case "archived": return { kind: "restore", label: "Restore" };
    case "dropped": return { kind: "archive", label: "Archive" };
    case "enrolled": return { kind: "open_enrollments", label: "Enrollments", href: "/admin/enrollments" };
    case "paid": return { kind: "enroll", label: "Enroll", href: "/admin/enrollments" };
    case "accepted": return { kind: "enroll", label: "Enroll", href: "/admin/enrollments" };
    case "applied":
      return { kind: "open_application", label: "Review", href: row.applicationId ? `/admin/applications/${row.applicationId}` : "/admin/applications" };
    case "started": return row.profileId
      ? { kind: "send_apply_link", label: "Send apply link" }
      : { kind: "copy_apply_link", label: "Copy apply link" };
    case "asked": return { kind: "copy_apply_link", label: "Copy apply link" };
    case "signed_up": return { kind: "approve_users", label: "Approve", href: "/admin/users" };
  }
}

const DAY = 86_400_000;

/** What (if anything) needs the owner's attention for this person right now. Rank 1 is most urgent. */
export function needsYouFor(
  r: Pick<PipelineRow, "stage" | "dates" | "lastPersonalContact">,
  signedUpAt: string | null,
  now: number
): NeedsYou | null {
  const personal = ts(r.lastPersonalContact?.at);
  switch (r.stage) {
    case "applied": return { reason: "Review application", rank: 1, since: r.dates.submittedAt };
    case "paid": return { reason: "Enroll in a course", rank: 2, since: r.dates.lastPaidAt };
    case "accepted": return { reason: "Send payment link", rank: 3, since: r.dates.decidedAt };
    case "signed_up": return { reason: "Approve account", rank: 4, since: signedUpAt };
    case "started":
      if (personal && now - personal < 7 * DAY) return null;
      return { reason: "Nudge to finish", rank: 5, since: r.lastPersonalContact?.at ?? r.dates.startedAt };
    case "asked":
      if (personal) return null;
      return { reason: "Not contacted yet", rank: 6, since: r.dates.askedAt };
    default: return null;
  }
}

export function buildPipeline(input: PipelineInput, nowArg: Date | number = Date.now()): PipelineRow[] {
  const now = typeof nowArg === "number" ? nowArg : nowArg.getTime();
  const people = new Map<string, Person>();
  const get = (email: string): Person => {
    let p = people.get(email);
    if (!p) people.set(email, (p = { email, info: [], apps: [], profile: null }));
    return p;
  };
  const profileById = new Map(input.profiles.map((p) => [p.id, p]));
  for (const p of input.profiles) if (norm(p.email)) get(norm(p.email)).profile = p;
  for (const i of input.infoRequests) if (norm(i.email)) get(norm(i.email)).info.push(i);
  for (const a of input.applications) {
    if (a.deletedAt) continue;
    const email = norm(a.email) || norm(a.userId ? profileById.get(a.userId)?.email : null);
    if (email) get(email).apps.push(a);
  }

  const suppressed = new Set([...input.suppressed].map(norm));
  const rows: PipelineRow[] = [];

  for (const person of people.values()) {
    const { email, profile } = person;
    const info = [...person.info].sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
    const apps = [...person.apps].sort((a, b) => ts(a.createdAt) - ts(b.createdAt));
    const app = apps.length ? apps[apps.length - 1] : null;
    const enrolls = profile ? input.enrollments.filter((e) => e.studentId === profile.id) : [];
    const paid = profile
      ? input.payments.filter((x) => x.studentId === profile.id && x.status === "paid" && !x.deletedAt)
      : [];
    const events = input.events
      .map((e, idx) => ({ e, idx }))
      .filter((x) => norm(x.e.email) === email)
      .sort((a, b) => ts(a.e.occurredAt) - ts(b.e.occurredAt) || a.idx - b.idx)
      .map((x) => x.e);
    const leadEvents = events.filter((e) => e.kind === "lead_archived" || e.kind === "lead_restored");
    const leadArchived = leadEvents.length > 0 && leadEvents[leadEvents.length - 1].kind === "lead_archived";

    const { stage, subLabel } = stageOf({
      profile, app, hasInfo: info.length > 0, leadArchived, enrollments: enrolls,
      paidCount: paid.length, isStudent: profile?.role === "student",
    });

    const contacts = events.filter((e) => e.kind === "contacted" || e.kind === "apply_link_sent");
    const lastC = contacts.length ? contacts[contacts.length - 1] : null;

    const infoIds = new Set(info.map((i) => i.id));
    const appIds = new Set(apps.map((a) => a.id));
    const sends = input.dripSends.filter(
      (d) => (d.leadKind === "info_request" && infoIds.has(d.leadId)) || (d.leadKind === "application" && appIds.has(d.leadId))
    );
    const sentAt = (step: number): string | null =>
      sends.filter((d) => d.step === step).map((d) => d.sentAt).sort((a, b) => ts(a) - ts(b))[0] ?? null;
    const ann = input.announcementSends.filter((a) => norm(a.email) === email).map((a) => a.sentAt).sort()[0] ?? null;

    const withSource = [...info.map((i) => ({ s: i.source, at: i.createdAt })), ...apps.map((a) => ({ s: a.source, at: a.createdAt }))]
      .filter((x) => x.s)
      .sort((a, b) => ts(a.at) - ts(b.at));
    const source = withSource[0]?.s ?? null;

    const firstApp = apps[0] ?? null;
    const paidAts = paid.map((x) => x.paidAt ?? x.createdAt).sort((a, b) => ts(a) - ts(b));
    const activeEnr = enrolls.filter((e) => e.status === "active");
    const dates = {
      askedAt: info[0]?.createdAt ?? null,
      startedAt: firstApp ? (firstApp.quickStartAt ?? firstApp.createdAt) : null,
      submittedAt: app?.submittedAt ?? null,
      decidedAt: app?.decidedAt ?? null,
      firstPaidAt: paidAts[0] ?? null,
      lastPaidAt: paidAts[paidAts.length - 1] ?? null,
      enrolledAt: activeEnr.map((e) => e.createdAt).sort((a, b) => ts(a) - ts(b))[0] ?? null,
      archivedAt: profile?.archivedAt ?? (leadArchived ? leadEvents[leadEvents.length - 1].occurredAt : null),
    };

    const personalList = contacts.map((c) => ({ at: c.occurredAt, channel: c.channel, note: c.note, kind: c.kind }));
    const lastPersonalContact = lastC ? { at: lastC.occurredAt, channel: lastC.channel, note: lastC.note } : null;

    const partial = {
      applicationId: app?.id ?? null,
      profileId: profile?.id ?? null,
      paidCount: paid.length,
    };
    const built: PipelineRow = {
      email,
      name: realName(profile?.fullName) || realName(app?.fullName) || realName(info[info.length - 1]?.fullName) || email,
      phone: info.map((i) => i.phone).filter(Boolean).pop() ?? apps.map((a) => a.phone).filter(Boolean).pop() ?? null,
      stage,
      subLabel,
      source,
      sourceLabel: sourceLabel(source),
      heardAbout: apps.map((a) => a.heardAbout).filter(Boolean).pop() ?? null,
      alsoAskedInfo: info.length > 0 && stage !== "asked",
      dates,
      activeEnrollments: activeEnr.length,
      emails: {
        finishReminderAt: sentAt(0),
        drip: { 1: sentAt(1), 2: sentAt(2), 3: sentAt(3) },
        announcementAt: ann,
        unsubscribed: suppressed.has(email),
      },
      lastContact: latestContact([
        ...(lastC ? [{ at: lastC.occurredAt, channel: lastC.channel, note: lastC.note }] : []),
        ...autoEmails(sentAt(0), { 1: sentAt(1), 2: sentAt(2), 3: sentAt(3) }, ann),
      ]),
      internal: isInternalAddress(email, profile?.role),
      ...partial,
      infoRequestId: info[0]?.id ?? null,
      nextAction: nextActionFor(stage, partial),
      lastPersonalContact,
      contacts: personalList,
      needsYou: null,
    };
    built.needsYou = needsYouFor(built, profile?.createdAt ?? null, now);
    rows.push(built);
  }

  const latest = (r: PipelineRow): number => Math.max(...Object.values(r.dates).map(ts), ts(r.lastContact?.at));
  rows.sort(
    (a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || latest(b) - latest(a) || a.email.localeCompare(b.email)
  );
  return rows;
}

export function countByStage(rows: PipelineRow[], includeInternal: boolean): { total: number; byStage: Record<Stage, number> } {
  const byStage = Object.fromEntries(STAGE_ORDER.map((s) => [s, 0])) as Record<Stage, number>;
  let total = 0;
  for (const r of rows) {
    if (r.internal && !includeInternal) continue;
    byStage[r.stage]++;
    total++;
  }
  return { total, byStage };
}

// ---- Segments, sorting, summaries, timeline (pipeline page redesign, 2026-12-14) ----

export type View = "needs" | "leads" | "applicants" | "students" | "closed" | "all";
export const VIEWS: readonly View[] = ["needs", "leads", "applicants", "students", "closed", "all"];
export const VIEW_LABELS: Record<View, string> = {
  needs: "Needs you", leads: "Leads", applicants: "Applicants", students: "Students", closed: "Closed", all: "All",
};

export function parseViewParam(v: string | string[] | undefined | null): View {
  const s = Array.isArray(v) ? v[0] : v;
  return (VIEWS as readonly string[]).includes(s ?? "") ? (s as View) : "needs";
}

/** Closed is dropped/archived (signed-up-only people are always in Needs you, so never land here). */
export function inSegment(r: Pick<PipelineRow, "stage" | "needsYou">, view: View): boolean {
  switch (view) {
    case "all": return true;
    case "needs": return r.needsYou !== null;
    case "leads": return r.stage === "asked" || r.stage === "started";
    case "applicants": return r.stage === "applied" || r.stage === "accepted" || r.stage === "paid";
    case "students": return r.stage === "enrolled";
    case "closed": return r.stage === "dropped" || r.stage === "archived" || (r.stage === "signed_up" && r.needsYou === null);
  }
}

export function countByView(rows: PipelineRow[], includeInternal: boolean): Record<View, number> {
  const out = Object.fromEntries(VIEWS.map((v) => [v, 0])) as Record<View, number>;
  for (const r of rows) {
    if (r.internal && !includeInternal) continue;
    for (const v of VIEWS) if (inSegment(r, v)) out[v]++;
  }
  return out;
}

/** Newest activity of any kind (stage dates and contacts). */
export function lastActivity(r: PipelineRow): number {
  return Math.max(...Object.values(r.dates).map(ts), ts(r.lastContact?.at));
}

/** Needs you: by rank, then longest waiting first. Everywhere else: newest activity first. Returns a new array. */
export function sortForView(rows: PipelineRow[], view: View): PipelineRow[] {
  const out = [...rows];
  if (view === "needs") {
    out.sort((a, b) => {
      const ra = a.needsYou?.rank ?? 99, rb = b.needsYou?.rank ?? 99;
      if (ra !== rb) return ra - rb;
      const sa = ts(a.needsYou?.since) || Infinity, sb = ts(b.needsYou?.since) || Infinity;
      return sa - sb || a.email.localeCompare(b.email);
    });
  } else {
    out.sort((a, b) => lastActivity(b) - lastActivity(a) || a.email.localeCompare(b.email));
  }
  return out;
}

/** Case-insensitive match on name, email or phone (digits compared without punctuation). */
export function matchesQuery(r: Pick<PipelineRow, "name" | "email" | "phone">, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  if (r.name.toLowerCase().includes(q) || r.email.includes(q)) return true;
  const digits = q.replace(/\D/g, "");
  return digits.length >= 3 && (r.phone ?? "").replace(/\D/g, "").includes(digits);
}

const SHORT = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
export function shortDate(iso: string): string {
  return SHORT.format(new Date(iso));
}

/** "today", "yesterday", "6 days ago", "3 weeks ago", "2 months ago". */
export function ageLabel(iso: string, now: number): string {
  const days = Math.max(0, Math.floor((now - ts(iso)) / DAY));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

const CONTACT_VERB: Record<string, string> = {
  call: "Called", text: "Texted", email: "Emailed", in_person: "Met", other: "Contacted",
};

function contactLabel(c: { at: string; channel: string | null; note: string | null; kind?: string }): string {
  const verb = c.kind === "apply_link_sent" ? "Apply link sent" : CONTACT_VERB[c.channel ?? ""] ?? "Contacted";
  return `${verb} ${shortDate(c.at)}${c.note ? `: ${c.note}` : ""}`;
}

export type TimelineEntry = { at: string; label: string };

/** Stage dates + automatic emails + logged contacts, oldest first. */
export function timelineEntries(r: PipelineRow): TimelineEntry[] {
  const d = r.dates;
  const out: TimelineEntry[] = [];
  const add = (at: string | null, label: string) => { if (at) out.push({ at, label: `${label} ${shortDate(at)}` }); };
  add(d.askedAt, "Asked");
  add(d.startedAt, "Started");
  add(d.submittedAt, "Applied");
  add(d.decidedAt, "Decided");
  add(d.firstPaidAt, "Paid");
  add(d.enrolledAt, "Enrolled");
  add(d.archivedAt, "Archived");
  add(r.emails.finishReminderAt, "Finish reminder");
  for (const n of [1, 2, 3] as const) add(r.emails.drip[n], `Week ${n}`);
  add(r.emails.announcementAt, "Announcement");
  for (const c of r.contacts) out.push({ at: c.at, label: contactLabel(c) });
  return out
    .map((e, i) => ({ e, i }))
    .sort((a, b) => ts(a.e.at) - ts(b.e.at) || a.i - b.i)
    .map((x) => x.e);
}

export type Rail = "warning" | "info" | "success" | "none";
export function railOf(r: Pick<PipelineRow, "stage" | "needsYou">): Rail {
  if (r.needsYou) return "warning";
  if (r.stage === "asked" || r.stage === "started") return "info";
  if (r.stage === "paid" || r.stage === "enrolled" || r.stage === "accepted") return "success";
  return "none";
}

/** Line 2 of a collapsed row: a lead phrase (coloured) and the plain facts after it. */
export function rowSummary(r: PipelineRow, now: number): { lead: string; rest: string[] } {
  const lead = r.needsYou?.reason
    ?? (r.stage === "asked" || r.stage === "started" ? "Waiting on them"
      : r.stage === "enrolled" ? "Enrolled"
      : r.stage === "dropped" ? (r.subLabel ?? "Dropped")
      : r.stage === "archived" ? "Archived"
      : STAGE_LABELS[r.stage]);
  const d = r.dates;
  const fact: [string, string | null] =
    r.stage === "asked" ? ["asked", d.askedAt]
    : r.stage === "started" ? ["started", d.startedAt]
    : r.stage === "applied" ? ["applied", d.submittedAt]
    : r.stage === "accepted" ? ["accepted", d.decidedAt]
    : r.stage === "paid" ? ["paid", d.lastPaidAt]
    : r.stage === "enrolled" ? ["enrolled", d.enrolledAt]
    : r.stage === "archived" ? ["archived", d.archivedAt]
    : ["", null];
  const rest: string[] = [];
  const p = r.lastPersonalContact;
  const dateFact = fact[1] ? `${fact[0]} ${ageLabel(fact[1], now)}` : null;
  if (p) {
    rest.push(contactLabel({ ...p, kind: r.contacts[r.contacts.length - 1]?.kind }));
    if (dateFact) rest.push(dateFact);
  } else {
    if (dateFact) rest.push(dateFact);
    if (r.sourceLabel !== "Meta ad" && r.sourceLabel !== "Direct") rest.push(r.sourceLabel);
    const auto = r.lastContact;
    if (auto && auto.note?.endsWith("(automatic)")) {
      rest.push(`${auto.note.replace(" (automatic)", "")} ${shortDate(auto.at)}`);
    }
  }
  if (p && r.sourceLabel !== "Meta ad" && r.sourceLabel !== "Direct") rest.push(r.sourceLabel);
  return { lead, rest };
}
