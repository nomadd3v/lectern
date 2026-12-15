// Unit tests for pipeline.
import { describe, expect, it } from "vitest";
import {
  ageLabel, countByView, inSegment, matchesQuery, parseViewParam, rowSummary, sortForView, timelineEntries,
  buildPipeline, countByStage, isInternalAddress, nextActionFor, parseStageParam, sourceLabel, STAGE_ORDER,
  type PipelineInput, type Stage,
} from "./pipeline";

const empty = (): PipelineInput => ({
  infoRequests: [], applications: [], profiles: [], enrollments: [], payments: [],
  dripSends: [], suppressed: [], announcementSends: [], events: [],
});
const D = (d: number) => `2026-12-${String(d).padStart(2, "0")}T12:00:00Z`;

const info = (id: string, email: string, extra: object = {}) =>
  ({ id, email, fullName: "Ann Info", phone: "555-010-0101", source: null, createdAt: D(1), ...extra });
const app = (id: string, email: string, status: string, extra: object = {}) => ({
  id, userId: null, email, fullName: "Ann App", status, source: null, heardAbout: null, phone: null,
  createdAt: D(2), submittedAt: null, decidedAt: null, ...extra,
});
const prof = (id: string, email: string, status = "approved", extra: object = {}) =>
  ({ id, email, fullName: "Pat Profile", role: "student", status, archivedAt: null, createdAt: D(2), ...extra });

function one(input: PipelineInput) {
  const rows = buildPipeline(input);
  expect(rows).toHaveLength(1);
  return rows[0];
}

describe("stages, one per row of the plan table", () => {
  it("archived (profile)", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test", "rejected", { archivedAt: D(5) })];
    expect(one(i).stage).toBe("archived");
  });
  it("archived (lead event, no profile)", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.events = [{ email: "a@x.test", kind: "lead_archived", channel: null, note: null, occurredAt: D(4) }];
    expect(one(i).stage).toBe("archived");
  });
  it("dropped: declined, removed, dropped all courses", () => {
    let i = empty(); i.applications = [app("a1", "a@x.test", "rejected")];
    expect(one(i)).toMatchObject({ stage: "dropped", subLabel: "Declined" });
    i = empty(); i.profiles = [prof("p1", "a@x.test", "rejected")];
    expect(one(i)).toMatchObject({ stage: "dropped", subLabel: "Removed" });
    i = empty(); i.profiles = [prof("p1", "a@x.test")];
    i.enrollments = [{ studentId: "p1", status: "dropped", createdAt: D(3) }];
    expect(one(i)).toMatchObject({ stage: "dropped", subLabel: "Dropped all courses" });
  });
  it("enrolled", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test")];
    i.enrollments = [{ studentId: "p1", status: "active", createdAt: D(3) }];
    const r = one(i);
    expect(r.stage).toBe("enrolled"); expect(r.activeEnrollments).toBe(1); expect(r.paidCount).toBe(0);
  });
  it("paid", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test")];
    i.payments = [{ studentId: "p1", status: "paid", paidAt: D(3), createdAt: D(3) }];
    expect(one(i).stage).toBe("paid");
  });
  it("accepted", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "accepted")];
    expect(one(i).stage).toBe("accepted");
  });
  it("applied", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "submitted", { submittedAt: D(3) })];
    const r = one(i);
    expect(r.stage).toBe("applied");
    expect(r.nextAction).toMatchObject({ kind: "open_application", href: "/admin/applications/a1" });
  });
  it("started", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "draft")];
    expect(one(i).stage).toBe("started");
  });
  it("asked for info", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    const r = one(i);
    expect(r.stage).toBe("asked"); expect(r.phone).toBe("555-010-0101");
  });
  it("signed up only", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test", "pending")];
    expect(one(i).stage).toBe("signed_up");
  });
});

describe("precedence", () => {
  const enr = (status: string) => [{ studentId: "p1", status, createdAt: D(3) }];
  const paidRow = [{ studentId: "p1", status: "paid", paidAt: D(3), createdAt: D(3) }];
  it("archived beats dropped", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test", "rejected", { archivedAt: D(6) })];
    i.enrollments = enr("dropped");
    expect(one(i).stage).toBe("archived");
  });
  it("dropped beats enrolled when the profile is rejected", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test", "rejected")]; i.enrollments = enr("active");
    expect(one(i).stage).toBe("dropped");
  });
  it("enrolled beats paid", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test")]; i.enrollments = enr("active"); i.payments = paidRow;
    expect(one(i).stage).toBe("enrolled");
  });
  it("accepted with a refunded-only payment stays accepted", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "accepted", { userId: "p1" })];
    i.profiles = [prof("p1", "a@x.test")];
    i.payments = [{ studentId: "p1", status: "refunded", paidAt: D(3), createdAt: D(3) }];
    expect(one(i).stage).toBe("accepted");
  });
  it("a soft-deleted payment is ignored", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "accepted")]; i.profiles = [prof("p1", "a@x.test")];
    i.payments = [{ ...paidRow[0], deletedAt: D(4) }];
    const r = one(i);
    expect(r.stage).toBe("accepted"); expect(r.paidCount).toBe(0);
  });
  it("a soft-deleted application is ignored", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.applications = [app("a1", "a@x.test", "submitted", { deletedAt: D(4) })];
    expect(one(i).stage).toBe("asked");
  });
});

describe("merging", () => {
  it("info request + draft, different case, is one row: Started, alsoAskedInfo", () => {
    const i = empty(); i.infoRequests = [info("i1", "Ann@X.test")]; i.applications = [app("a1", " ann@x.TEST ", "draft")];
    const r = one(i);
    expect(r.stage).toBe("started"); expect(r.alsoAskedInfo).toBe(true); expect(r.email).toBe("ann@x.test");
  });
  it("two info requests for one email give one row with the earliest date", () => {
    const i = empty();
    i.infoRequests = [info("i2", "a@x.test", { createdAt: D(5) }), info("i1", "a@x.test", { createdAt: D(2) })];
    const r = one(i);
    expect(r.dates.askedAt).toBe(D(2)); expect(r.infoRequestId).toBe("i1");
  });
  it("an application with no email joins its profile by user id", () => {
    const i = empty(); i.profiles = [prof("p1", "a@x.test", "pending")];
    i.applications = [app("a1", null as unknown as string, "draft", { userId: "p1" })];
    expect(one(i).stage).toBe("started");
  });
  it("source is the earliest non-null; heard_about shows", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test", { source: "fb-region:v1", createdAt: D(3) })];
    i.applications = [app("a1", "a@x.test", "draft", { source: "site", createdAt: D(1), heardAbout: "A friend" })];
    const r = one(i);
    expect(r.source).toBe("site"); expect(r.heardAbout).toBe("A friend");
  });
});

describe("emails and contact", () => {
  it("drip sends attach by lead id for both lead kinds; step 0 is the finish reminder", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")]; i.applications = [app("a1", "a@x.test", "draft")];
    i.dripSends = [
      { leadKind: "info_request", leadId: "i1", step: 1, sentAt: D(8) },
      { leadKind: "application", leadId: "a1", step: 0, sentAt: D(2) },
      { leadKind: "application", leadId: "a1", step: 2, sentAt: D(15) },
      { leadKind: "application", leadId: "other", step: 3, sentAt: D(20) },
    ];
    const r = one(i);
    expect(r.emails.finishReminderAt).toBe(D(2));
    expect(r.emails.drip).toEqual({ 1: D(8), 2: D(15), 3: null });
  });
  it("flags unsubscribed and the announcement", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")]; i.suppressed = ["A@X.test"];
    i.announcementSends = [{ email: "a@x.test", sentAt: D(9) }];
    const r = one(i);
    expect(r.emails.unsubscribed).toBe(true); expect(r.emails.announcementAt).toBe(D(9));
  });
  it("last contact is the newest contacted / apply_link_sent; notes do not count", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.events = [
      { email: "a@x.test", kind: "contacted", channel: "call", note: "vm", occurredAt: D(3) },
      { email: "a@x.test", kind: "apply_link_sent", channel: "email", note: null, occurredAt: D(5) },
      { email: "a@x.test", kind: "note", channel: null, note: "x", occurredAt: D(7) },
    ];
    expect(one(i).lastContact).toEqual({ at: D(5), channel: "email", note: null });
  });
  it("automatic emails count as contacts; a newer manual log wins", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.announcementSends = [{ email: "a@x.test", sentAt: D(9) }];
    i.dripSends = [{ leadKind: "info_request", leadId: "i1", step: 1, sentAt: D(13) }];
    expect(one(i).lastContact).toEqual({ at: D(13), channel: "email", note: "Week 1 email (automatic)" });
    i.events = [{ email: "a@x.test", kind: "contacted", channel: "call", note: "spoke", occurredAt: D(14) }];
    expect(one(i).lastContact).toEqual({ at: D(14), channel: "call", note: "spoke" });
  });
  it("announcement alone counts as a contact", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.announcementSends = [{ email: "a@x.test", sentAt: D(9) }];
    expect(one(i).lastContact).toEqual({ at: D(9), channel: "email", note: "Announcement (automatic)" });
  });
  it("skips an email-shaped profile name in favour of the application name", () => {
    const i = empty();
    i.profiles = [prof("p1", "a@x.test", "pending", { fullName: "a@x.test" })];
    i.applications = [app("a1", "a@x.test", "draft", { userId: "p1" })];
    expect(one(i).name).toBe("Ann App");
  });
  it("lead archived then restored is not archived", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.events = [
      { email: "a@x.test", kind: "lead_archived", channel: null, note: null, occurredAt: D(3) },
      { email: "a@x.test", kind: "lead_restored", channel: null, note: null, occurredAt: D(4) },
    ];
    expect(one(i).stage).toBe("asked");
  });
});

describe("helpers", () => {
  it("isInternalAddress", () => {
    expect(isInternalAddress("lms-admin-test@example.test")).toBe(true);
    expect(isInternalAddress("lms-student-test@example.test")).toBe(true);
    expect(isInternalAddress("x@demo.example.test")).toBe(true);
    expect(isInternalAddress("smoke+1@example.com")).toBe(true);
    expect(isInternalAddress("real@example.com", "admin")).toBe(true);
    expect(isInternalAddress("real@example.com", "instructor")).toBe(true);
    expect(isInternalAddress("real@example.com", "student")).toBe(false);
    expect(isInternalAddress("mark@example.test")).toBe(false);
    expect(isInternalAddress("lms-x@other.com")).toBe(false);
  });
  it("sourceLabel", () => {
    expect(sourceLabel("fb-region:v2")).toBe("Meta ad");
    expect(sourceLabel("open-house")).toBe("Open house QR / handout");
    expect(sourceLabel("mystery:x")).toBe("mystery");
    expect(sourceLabel(null)).toBe("Direct");
  });
  it("countByStage with and without internal", () => {
    const i = empty();
    i.infoRequests = [info("i1", "a@x.test"), info("i2", "lms-student-test@example.test")];
    const rows = buildPipeline(i);
    expect(countByStage(rows, false)).toMatchObject({ total: 1, byStage: { asked: 1 } });
    expect(countByStage(rows, true)).toMatchObject({ total: 2, byStage: { asked: 2 } });
  });
  it("parseStageParam rejects junk", () => {
    expect(parseStageParam("started")).toBe("started");
    expect(parseStageParam(["applied", "x"])).toBe("applied");
    for (const bad of ["", "nope", "__proto__", undefined, null]) expect(parseStageParam(bad)).toBeNull();
  });
  it("every stage returns exactly one next action", () => {
    for (const s of STAGE_ORDER as readonly Stage[]) {
      const a = nextActionFor(s, { applicationId: "a1", profileId: "p1", paidCount: 0 });
      expect(a.kind).toBeTruthy(); expect(a.label).toBeTruthy();
    }
    expect(nextActionFor("started", { applicationId: "a", profileId: null, paidCount: 0 }).kind).toBe("copy_apply_link");
  });
  it("sorts by stage order then newest first", () => {
    const i = empty();
    i.infoRequests = [info("i1", "old@x.test", { createdAt: D(1) }), info("i2", "new@x.test", { createdAt: D(9) })];
    i.applications = [app("a1", "d@x.test", "draft")];
    expect(buildPipeline(i).map((r) => r.email)).toEqual(["new@x.test", "old@x.test", "d@x.test"]);
  });
});

const NOW = Date.parse("2026-12-14T12:00:00Z");
const ev = (email: string, kind: string, d: number, extra: object = {}) =>
  ({ email, kind, channel: "call", note: null, occurredAt: D(d), ...extra });
const rowsOf = (i: PipelineInput) => buildPipeline(i, NOW);

describe("needsYou", () => {
  it("applied -> Review application, rank 1, since submittedAt", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "submitted", { submittedAt: D(3) })];
    expect(rowsOf(i)[0].needsYou).toEqual({ reason: "Review application", rank: 1, since: D(3) });
  });
  it("paid not enrolled -> rank 2; accepted -> rank 3", () => {
    const i = empty();
    i.profiles = [prof("p1", "p@x.test")];
    i.payments = [{ studentId: "p1", status: "paid", paidAt: D(4), createdAt: D(4) }];
    expect(rowsOf(i)[0].needsYou).toMatchObject({ reason: "Enroll in a course", rank: 2, since: D(4) });
    const j = empty(); j.applications = [app("a1", "a@x.test", "accepted", { decidedAt: D(5) })];
    expect(rowsOf(j)[0].needsYou).toMatchObject({ reason: "Send payment link", rank: 3, since: D(5) });
  });
  it("signed up only -> rank 4", () => {
    const i = empty(); i.profiles = [prof("p1", "s@x.test", "pending")];
    expect(rowsOf(i)[0].needsYou).toMatchObject({ reason: "Approve account", rank: 4, since: D(2) });
  });
  it("started: nudge only when no personal contact within 7 days", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "draft")];
    expect(rowsOf(i)[0].needsYou).toMatchObject({ reason: "Nudge to finish", rank: 5 });
    i.events = [ev("a@x.test", "contacted", 10)];
    expect(rowsOf(i)[0].needsYou).toBeNull();
    i.events = [ev("a@x.test", "contacted", 3)];
    expect(rowsOf(i)[0].needsYou).toMatchObject({ rank: 5, since: D(3) });
  });
  it("asked: needs you until a personal contact; automatic emails do not clear it", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test")];
    i.announcementSends = [{ email: "a@x.test", sentAt: D(9) }];
    expect(rowsOf(i)[0].needsYou).toMatchObject({ reason: "Not contacted yet", rank: 6 });
    expect(rowsOf(i)[0].lastContact?.at).toBe(D(9)); // existing behaviour kept
    expect(rowsOf(i)[0].lastPersonalContact).toBeNull();
    i.events = [ev("a@x.test", "apply_link_sent", 10, { channel: "email" })];
    expect(rowsOf(i)[0].needsYou).toBeNull();
    expect(rowsOf(i)[0].lastPersonalContact?.at).toBe(D(10));
  });
  it("enrolled / dropped / archived never need you", () => {
    const i = empty(); i.applications = [app("a1", "a@x.test", "rejected")];
    expect(rowsOf(i)[0].needsYou).toBeNull();
  });
});

describe("segments and sorting", () => {
  const mix = () => {
    const i = empty();
    i.infoRequests = [info("i1", "ask@x.test", { createdAt: D(1) }), info("i2", "ask2@x.test", { createdAt: D(6) })];
    i.applications = [
      app("a1", "applied@x.test", "submitted", { submittedAt: D(8) }),
      app("a2", "applied2@x.test", "submitted", { submittedAt: D(4) }),
      app("a3", "no@x.test", "rejected"),
      app("a4", "draft@x.test", "draft"),
    ];
    i.profiles = [prof("p1", "stu@x.test")];
    i.enrollments = [{ studentId: "p1", status: "active", createdAt: D(3) }];
    i.events = [ev("ask2@x.test", "contacted", 7)];
    return rowsOf(i);
  };
  it("assigns segments", () => {
    const rows = mix();
    const seg = (v: Parameters<typeof inSegment>[1]) => rows.filter((r) => inSegment(r, v)).map((r) => r.email).sort();
    expect(seg("needs")).toEqual(["applied2@x.test", "applied@x.test", "ask@x.test", "draft@x.test"]);
    expect(seg("leads")).toEqual(["ask2@x.test", "ask@x.test", "draft@x.test"]);
    expect(seg("applicants")).toEqual(["applied2@x.test", "applied@x.test"]);
    expect(seg("students")).toEqual(["stu@x.test"]);
    expect(seg("closed")).toEqual(["no@x.test"]);
    expect(seg("all")).toHaveLength(rows.length);
    expect(countByView(rows, false)).toMatchObject({ needs: 4, leads: 3, applicants: 2, students: 1, closed: 1 });
  });
  it("needs sorts by rank then longest waiting; other views newest first", () => {
    const rows = mix();
    expect(sortForView(rows.filter((r) => inSegment(r, "needs")), "needs").map((r) => r.email))
      .toEqual(["applied2@x.test", "applied@x.test", "draft@x.test", "ask@x.test"]);
    expect(sortForView(rows.filter((r) => inSegment(r, "leads")), "leads").map((r) => r.email)[0]).toBe("ask2@x.test");
  });
  it("parseViewParam defaults to needs", () => {
    expect(parseViewParam(undefined)).toBe("needs");
    expect(parseViewParam("bogus")).toBe("needs");
    expect(parseViewParam(["closed"])).toBe("closed");
    expect(parseViewParam("all")).toBe("all");
  });
  it("matchesQuery covers name, email, phone digits", () => {
    const r = { name: "Ann Info", email: "ann@x.test", phone: "(555) 010-0101" };
    expect(matchesQuery(r, "ann i")).toBe(true);
    expect(matchesQuery(r, "X.TEST")).toBe(true);
    expect(matchesQuery(r, "555-010")).toBe(true);
    expect(matchesQuery(r, "zzz")).toBe(false);
    expect(matchesQuery(r, "  ")).toBe(true);
  });
});

describe("timeline and summary", () => {
  it("timeline is chronological and merges stage dates, auto emails and contacts", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test", { createdAt: D(5) })];
    i.announcementSends = [{ email: "a@x.test", sentAt: D(9) }];
    i.dripSends = [{ leadKind: "info_request", leadId: "i1", step: 1, sentAt: D(13) }];
    i.events = [ev("a@x.test", "contacted", 14, { note: "reached" })];
    expect(timelineEntries(rowsOf(i)[0]).map((e) => e.label)).toEqual([
      "Asked Dec 5", "Announcement Dec 9", "Week 1 Dec 13", "Called Dec 14: reached",
    ]);
  });
  it("ageLabel", () => {
    expect(ageLabel(D(14), NOW)).toBe("today");
    expect(ageLabel(D(13), NOW)).toBe("yesterday");
    expect(ageLabel(D(8), NOW)).toBe("6 days ago");
    expect(ageLabel("2026-11-20T12:00:00Z", NOW)).toBe("3 weeks ago");
  });
  it("rowSummary: reason + facts, then personal contact form", () => {
    const i = empty(); i.infoRequests = [info("i1", "a@x.test", { createdAt: D(8), source: "fb-x" })];
    i.dripSends = [{ leadKind: "info_request", leadId: "i1", step: 1, sentAt: D(13) }];
    expect(rowSummary(rowsOf(i)[0], NOW)).toEqual({ lead: "Not contacted yet", rest: ["asked 6 days ago", "Week 1 email Dec 13"] });
    i.events = [ev("a@x.test", "contacted", 10, { note: "left voicemail" })];
    expect(rowSummary(rowsOf(i)[0], NOW)).toEqual({ lead: "Waiting on them", rest: ["Called Dec 10: left voicemail", "asked 6 days ago"] });
  });
});
