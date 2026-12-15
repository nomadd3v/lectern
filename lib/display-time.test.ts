// QA sweep 2026-12-10: dates/times rendered in the server's zone (UTC on Vercel) read five hours
// ahead, and client components disagreed with the server render (React hydration error #418).
// Every display helper is pinned to DISPLAY_TZ, so these hold whatever zone the process runs in.
import { describe, expect, it } from "vitest";
import { DISPLAY_TZ, formatDate, formatDateOnly, formatDateTime, formatShortDateTime, formatTime } from "./utils";

describe("display helpers use the school zone", () => {
  it("is Eastern", () => expect(DISPLAY_TZ).toBe("America/New_York"));
  it("formatDateTime shows Eastern clock time, not UTC", () => {
    // 18:48 UTC on Nov 17 = 1:48 PM EST (the OT syllabus announcement showed 6:48 PM)
    expect(formatDateTime("2026-11-17T18:48:34Z")).toBe("Nov 17, 2026, 1:48 PM ET");
  });
  it("an evening timestamp keeps its Eastern date (no roll to tomorrow)", () => {
    expect(formatDate("2026-12-11T02:30:00Z")).toBe("Dec 10, 2026");
    expect(formatDateTime("2026-12-10T23:11:00Z")).toBe("Dec 10, 2026, 6:11 PM ET");
  });
  it("bare DATE columns keep their calendar day", () => {
    expect(formatDateOnly("2027-09-06")).toBe("Sep 6, 2027");
    expect(formatDate("2027-09-06")).toBe("Sep 6, 2027");
    expect(formatDateOnly("2027-01-01")).toBe("Jan 1, 2027");
  });
  it("formatTime / formatShortDateTime (client autosave labels) are zone-pinned", () => {
    expect(formatTime("2026-12-10T23:09:00Z")).toBe("6:09 PM ET");
    expect(formatTime(new Date("2026-07-01T16:00:00Z"))).toBe("12:00 PM ET"); // EDT
    expect(formatShortDateTime("2026-12-10T23:09:00Z")).toBe("Dec 10, 6:09 PM ET");
  });
  it("is the same answer under any process TZ", () => {
    const prev = process.env.TZ;
    try {
      for (const tz of ["UTC", "America/Los_Angeles", "Pacific/Auckland"]) {
        process.env.TZ = tz;
        expect(formatTime("2026-12-10T23:09:00Z")).toBe("6:09 PM ET");
        expect(formatDate("2026-12-11T02:30:00Z")).toBe("Dec 10, 2026");
      }
    } finally {
      process.env.TZ = prev;
    }
  });
});
