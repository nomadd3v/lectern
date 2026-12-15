// Unit tests for announcement.
import { describe, expect, it } from "vitest";
import {
  ANNOUNCEMENT_KEY,
  groupBySource,
  applySkip,
  isExcludedAddress,
  parseSkipList,
  selectRecipients,
  sendAllowed,
  type SelectionInput,
} from "./announcement";
import { ANNOUNCEMENT_COPY, renderAnnouncementEmail } from "./drip-render";

const empty: SelectionInput = { infoLeads: [], applications: [], profiles: [], enrollments: [], suppressed: [] };
const prof = (id: string, email: string, role = "student", status = "approved") => ({
  id, email, fullName: id, role, status,
});

describe("selectRecipients", () => {
  it("dedupes by lower-cased email and keeps the highest-priority source", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "Jane@Example.com", fullName: "Jane" }, { email: "jane@example.com", fullName: "Jane" }],
      applications: [{ email: "JANE@example.com", fullName: "Jane A", status: "draft" }],
      profiles: [prof("s1", "jane@EXAMPLE.com")],
      enrollments: [{ studentId: "s1", status: "active" }],
    });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ email: "jane@example.com", source: "student" });
  });

  it("includes info leads, draft and finished applicants, and active or completed students", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "a@x.com", fullName: "A" }],
      applications: [
        { email: "b@x.com", fullName: "B", status: "draft" },
        { email: "c@x.com", fullName: "C", status: "submitted" },
        { email: "d@x.com", fullName: "D", status: "accepted" },
      ],
      profiles: [prof("s1", "e@x.com"), prof("s2", "f@x.com"), prof("s3", "g@x.com")],
      enrollments: [{ studentId: "s1", status: "active" }, { studentId: "s2", status: "completed" }],
    });
    expect(r.map((x) => x.email).sort()).toEqual(["a@x.com", "b@x.com", "c@x.com", "d@x.com", "e@x.com", "f@x.com", "g@x.com"]);
    const g = groupBySource(r);
    expect(g.student).toHaveLength(3);
    expect(g.applicant).toHaveLength(3);
    expect(g.info_lead).toHaveLength(1);
  });

  it("never emails mark@example.test, in any list or case", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "Mark@example.test", fullName: "M" }],
      applications: [{ email: "mark@example.test", fullName: "M", status: "draft" }],
      profiles: [prof("s1", "mark@example.test")],
    });
    expect(r).toEqual([]);
  });

  it("excludes students whose enrolments are all dropped, even if they also appear as a lead", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "d@x.com", fullName: "D" }],
      applications: [{ email: "d@x.com", fullName: "D", status: "accepted" }],
      profiles: [prof("s1", "d@x.com"), prof("s2", "k@x.com")],
      enrollments: [
        { studentId: "s1", status: "dropped" },
        { studentId: "s2", status: "dropped" },
        { studentId: "s2", status: "active" },
      ],
    });
    expect(r.map((x) => x.email)).toEqual(["k@x.com"]);
  });

  it("excludes unsubscribed or suppressed addresses (any case)", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "u@x.com", fullName: "U" }, { email: "ok@x.com", fullName: "Ok" }],
      applications: [{ email: "U2@x.com", fullName: "U2", status: "draft" }],
      suppressed: ["U@X.com", "u2@x.com"],
    });
    expect(r.map((x) => x.email)).toEqual(["ok@x.com"]);
  });

  it("excludes all staff profiles, including when they also applied", () => {
    const r = selectRecipients({
      ...empty,
      applications: [{ email: "admin@x.com", fullName: "A", status: "draft" }, { email: "inst@x.com", fullName: "I", status: "draft" }],
      profiles: [prof("a", "admin@x.com", "admin"), prof("i", "inst@x.com", "instructor", "pending")],
    });
    expect(r).toEqual([]);
  });

  it("excludes throwaway test, demo accounts and rejected applicants", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "lms-student-test@example.test", fullName: "T" }],
      applications: [
        { email: "x@demo.example.test", fullName: "X", status: "draft" },
        { email: "no@x.com", fullName: "N", status: "rejected" },
      ],
      profiles: [prof("t", "lms-admin-test@example.test"), prof("d", "student1@demo.example.test")],
    });
    expect(r).toEqual([]);
    expect(isExcludedAddress("lms-instructor-test@example.test")).toBe(true);
    expect(isExcludedAddress("user@example.test")).toBe(false);
    expect(isExcludedAddress("not-an-email")).toBe(true);
  });

  it("excludes archived profiles, including when the same address also applied or asked", () => {
    const r = selectRecipients({
      ...empty,
      infoLeads: [{ email: "arch@x.com", fullName: "Arch" }],
      applications: [{ email: "arch@x.com", fullName: "Arch", status: "accepted" }],
      profiles: [
        { ...prof("a1", "arch@x.com"), archivedAt: "2026-12-01T00:00:00Z" },
        { ...prof("a2", "live@x.com"), archivedAt: null },
      ],
      enrollments: [{ studentId: "a1", status: "active" }, { studentId: "a2", status: "active" }],
    });
    expect(r.map((x) => x.email)).toEqual(["live@x.com"]);
  });

  it("ignores pending and revoked student profiles", () => {
    const r = selectRecipients({ ...empty, profiles: [prof("p", "p@x.com", "student", "pending")] });
    expect(r).toEqual([]);
  });
});

describe("sendAllowed", () => {
  it("is a dry run unless BOTH --send and the env guard are present", () => {
    expect(sendAllowed([], {})).toBe(false);
    expect(sendAllowed(["--send"], {})).toBe(false);
    expect(sendAllowed(["--send"], { ANNOUNCE_CONFIRM: "yes" })).toBe(false);
    expect(sendAllowed([], { ANNOUNCE_CONFIRM: ANNOUNCEMENT_KEY })).toBe(false);
    expect(sendAllowed(["--send"], { ANNOUNCE_CONFIRM: ANNOUNCEMENT_KEY })).toBe(true);
  });
});

describe("announcement copy", () => {
  const r = renderAnnouncementEmail({
    firstName: "Jane",
    siteUrl: "https://s.example",
    unsubscribeUrl: "https://s.example/unsubscribe?t=x",
  });
  const all = `${r.subject} ${r.html} ${r.text}`;

  it("has the approved subject, preheader and CTA to /program", () => {
    expect(ANNOUNCEMENT_COPY.subject).toBe("Example Seminary has been restructured");
    expect(ANNOUNCEMENT_COPY.preheader).toBe("More ways to take a course, and new pricing.");
    expect(r.html).toContain('href="https://s.example/program"');
    expect(r.html).toContain("See the courses");
    expect(r.html).toContain("Hi Jane,");
  });
  it("states the exact prices and the registration fee removal", () => {
    expect(r.text).toContain("Live, from March 2027, is $280 per course, or 4 payments of $75.");
    expect(r.text).toContain("Recorded is $175 per course, or 4 payments of $50.");
    expect(r.text).toContain("The $99 yearly registration fee is gone.");
    expect(r.text).toContain("If you have already paid, everything you paid for stays yours.");
  });
  it("carries the footer: address and unsubscribe link", () => {
    expect(r.html).toContain("100 Main Street, Anytown, ST 00000");
    expect(r.html).toContain('href="https://s.example/unsubscribe?t=x"');
    expect(r.text).toContain("Unsubscribe: https://s.example/unsubscribe?t=x");
    expect(r.html).not.toContain("{{");
  });
  it("has no dates and names no instructor", () => {
    // (the one date allowed is the Live opening, "March 2027", decided 2026-12-10)
    expect(all.replaceAll(/march 2027/gi, "")).not.toMatch(/january|february|march|april|may \d|june|july|august|september|october|november|december|\b20\d\d\b/i);
    expect(all).not.toMatch(/prof\. rivera|professor|adjunct|taught by/i);
  });
});

describe("skip list", () => {
  it("parses commas, spaces and newlines, lower-cased and unique", () => {
    expect(parseSkipList("A@x.com, b@x.com\n a@X.com;;")).toEqual(["a@x.com", "b@x.com"]);
  });
  it("removes only matching recipients and reports just those", () => {
    const rs = [
      { email: "a@x.com", fullName: "A", source: "student" as const },
      { email: "b@x.com", fullName: "B", source: "info_lead" as const },
    ];
    const { kept, matched } = applySkip(rs, ["b@x.com", "zzz@x.com"]);
    expect(kept.map((r) => r.email)).toEqual(["a@x.com"]);
    expect(matched).toEqual(["b@x.com"]);
  });
});
