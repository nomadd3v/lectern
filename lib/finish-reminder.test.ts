// Unit tests for finish reminder.
import { describe, expect, it } from "vitest";
import { easternHour, reminderDue } from "./finish-reminder";
import { runFinishReminders } from "./finish-reminder-run";
import { FINISH_REMINDER_COPY, renderFinishReminderEmail } from "./drip-render";
import type { DripMailer, DripStore, Lead } from "./drip-run";

const H = 3_600_000;
// 2026-12-08 15:00 UTC = 10:00 ET (inside sending hours)
const NOON_ISH = new Date("2026-12-08T15:00:00Z");
const NIGHT = new Date("2026-12-09T04:00:00Z"); // 23:00 ET
const env = { DRIP_ENABLED: "1", DRIP_UNSUB_SECRET: "sec" };

const lead = (n: number, ageH: number, opts: Partial<Lead> = {}, now = NOON_ISH): Lead => ({
  kind: "application", id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, tenantId: "t1",
  email: `p${n}@example.com`, fullName: `Person ${n}`, createdAt: new Date(now.getTime() - ageH * H), ...opts,
});

function fakeStore(leads: Lead[], opts: { stopped?: string[]; claimed?: [string, number][] } = {}) {
  const claims = new Set((opts.claimed ?? []).map(([i, s]) => `${i}:${s}`));
  const st: DripStore & { claims: Set<string>; released: string[] } = {
    claims, released: [],
    async candidates(from, to) { return leads.filter((l) => l.createdAt >= from && l.createdAt <= to); },
    async sentSteps(ids) {
      const m = new Map<string, Set<number>>();
      for (const c of claims) { const [i, s] = c.split(":"); if (ids.includes(i)) m.set(i, (m.get(i) ?? new Set()).add(Number(s))); }
      return m;
    },
    async stoppedEmails() { return new Set(opts.stopped ?? []); },
    async claim(l, s) { const k = `${l.id}:${s}`; if (claims.has(k)) return false; claims.add(k); return true; },
    async release(l, s) { claims.delete(`${l.id}:${s}`); st.released.push(`${l.id}:${s}`); },
  };
  return st;
}
const mailer = (ok = true) => { const sent: Parameters<DripMailer>[0][] = []; const mail: DripMailer = async (m) => { sent.push(m); return ok; }; return { sent, mail }; };
const link = async (e: string) => `https://lms.example.edu/auth/confirm?token_hash=T-${e}`;

describe("finish reminder timing", () => {
  it("reads Eastern time", () => {
    expect(easternHour(NOON_ISH)).toBe(10);
    expect(easternHour(NIGHT)).toBe(23);
  });
  it("is due from 3h to 24h after the quick start, only in sending hours", () => {
    expect(reminderDue(new Date(NOON_ISH.getTime() - 2 * H), NOON_ISH)).toBe(false);
    expect(reminderDue(new Date(NOON_ISH.getTime() - 3 * H), NOON_ISH)).toBe(true);
    expect(reminderDue(new Date(NOON_ISH.getTime() - 23 * H), NOON_ISH)).toBe(true);
    expect(reminderDue(new Date(NOON_ISH.getTime() - 25 * H), NOON_ISH)).toBe(false);
    expect(reminderDue(new Date(NIGHT.getTime() - 4 * H), NIGHT)).toBe(false);
  });
});

describe("runFinishReminders", () => {
  it("does nothing when the drip is off or it is night", async () => {
    const { sent, mail } = mailer();
    expect((await runFinishReminders({ store: fakeStore([lead(1, 4)]), mail, link, now: NOON_ISH, env: {} })).reason).toBe("disabled");
    const night = await runFinishReminders({ store: fakeStore([lead(1, 4, {}, NIGHT)]), mail, link, now: NIGHT, env });
    expect(night.reason).toBe("outside sending hours");
    expect(sent).toHaveLength(0);
  });

  it("sends once to a due draft, with a fresh sign-in link and a working unsubscribe link, and claims step 0", async () => {
    const store = fakeStore([lead(1, 4)]);
    const { sent, mail } = mailer();
    const r = await runFinishReminders({ store, mail, link, now: NOON_ISH, env });
    expect(r).toMatchObject({ ran: true, sent: 1 });
    expect(sent[0].to).toBe("p1@example.com");
    expect(sent[0].html).toContain("token_hash=T-p1@example.com");
    expect(sent[0].unsubscribeUrl).toMatch(/\/unsubscribe\?t=/);
    expect(store.claims.has(`${lead(1, 4).id}:0`)).toBe(true);
    // second run: already claimed, nothing more
    const again = await runFinishReminders({ store, mail, link, now: NOON_ISH, env });
    expect(again.sent).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it("skips info requests, too-new and too-old drafts, and stopped addresses", async () => {
    const store = fakeStore([
      lead(1, 4, { kind: "info_request" }),
      lead(2, 1),
      lead(3, 30),
      lead(4, 5),
    ], { stopped: ["p4@example.com"] });
    const { sent, mail } = mailer();
    const r = await runFinishReminders({ store, mail, link, now: NOON_ISH, env });
    expect(sent).toHaveLength(0);
    expect(r.skippedStopped).toBe(1);
  });

  it("mails an address once even with two drafts, and releases the claim when the send fails", async () => {
    const twice = fakeStore([lead(1, 5), lead(2, 4, { email: "p1@example.com" })]);
    const a = mailer();
    await runFinishReminders({ store: twice, mail: a.mail, link, now: NOON_ISH, env });
    expect(a.sent).toHaveLength(1);

    const failing = fakeStore([lead(5, 4)]);
    const b = mailer(false);
    const r = await runFinishReminders({ store: failing, mail: b.mail, link, now: NOON_ISH, env });
    expect(r.failed).toBe(1);
    expect(failing.released).toEqual([`${lead(5, 4).id}:0`]);
  });
});

describe("finish reminder copy", () => {
  const m = renderFinishReminderEmail({ firstName: "Jane", siteUrl: "https://s", unsubscribeUrl: "https://s/u", finishUrl: "https://s/f" });
  it("links the button to the finish URL and says why they got it", () => {
    expect(m.html).toContain('href="https://s/f"');
    expect(m.text).toContain("started an application");
    expect(m.text).toContain("Unsubscribe: https://s/u");
  });
  it("names no instructor and makes no promises the site does not", () => {
    const all = `${m.subject} ${m.html} ${m.text} ${FINISH_REMINDER_COPY.preheader}`;
    expect(all).not.toMatch(/prof\. rivera|professor|adjunct|taught by/i);
    expect(all).not.toMatch(/evening|accredited by|guarantee|scholarship|discount/i);
  });
});
