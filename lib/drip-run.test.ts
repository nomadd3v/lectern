// Unit tests for drip run.
import { describe, expect, it } from "vitest";
import { runDrip, type DripMailer, type DripStore, type Lead } from "./drip-run";
import { signUnsubscribeToken } from "./drip";

const D = 86_400_000;
const T0 = new Date("2026-12-04T00:00:00Z");
const env = { DRIP_ENABLED: "1", DRIP_SINCE: "2026-12-04T00:00:00Z", DRIP_UNSUB_SECRET: "sec" };
const lead = (n: number, ageDays: number, email = `p${n}@example.com`, kind: Lead["kind"] = "info_request"): Lead => ({
  kind, id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  tenantId: "t1", email, fullName: `Person ${n}`, createdAt: new Date(T0.getTime() - ageDays * D),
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
const okMail = () => { const sent: Parameters<DripMailer>[0][] = []; const mail: DripMailer = async (m) => { sent.push(m); return true; }; return { sent, mail }; };
// "since" must precede the leads in these scenarios
const since = { ...env, DRIP_SINCE: "2026-11-01T00:00:00Z" };

describe("runDrip", () => {
  it("does nothing, and reads nothing, when DRIP_ENABLED is unset", async () => {
    const store = fakeStore([lead(1, 7)]);
    store.candidates = async () => { throw new Error("must not read"); };
    const { sent, mail } = okMail();
    const r = await runDrip({ store, mail, now: T0, env: { ...since, DRIP_ENABLED: undefined } });
    expect(r).toMatchObject({ ran: false, reason: "disabled", sent: 0 });
    expect(sent).toHaveLength(0);
  });

  it("refuses to run without DRIP_SINCE or the unsubscribe secret", async () => {
    const { sent, mail } = okMail();
    const a = await runDrip({ store: fakeStore([lead(1, 7)]), mail, now: T0, env: { DRIP_ENABLED: "1", DRIP_UNSUB_SECRET: "x" } });
    const b = await runDrip({ store: fakeStore([lead(1, 7)]), mail, now: T0, env: { DRIP_ENABLED: "1", DRIP_SINCE: since.DRIP_SINCE } });
    expect(a.ran).toBe(false); expect(b.ran).toBe(false); expect(sent).toHaveLength(0);
  });

  it("sends step 1 at day 7, 2 at day 14, 3 at day 21 and records each", async () => {
    const { sent, mail } = okMail();
    const store = fakeStore([lead(1, 7), lead(2, 14), lead(3, 21)], { claimed: [[lead(2, 14).id, 1], [lead(3, 21).id, 1], [lead(3, 21).id, 2]] });
    const r = await runDrip({ store, mail, now: T0, env: since });
    expect(r.sent).toBe(3);
    expect(sent.map((m) => m.subject).sort()).toEqual(["How Example Seminary works", "What the core programme looks like", "Ready when you are"].sort());
    expect(store.claims.has(`${lead(1, 7).id}:1`)).toBe(true);
  });

  it("is idempotent: a second run the same day sends nothing", async () => {
    const { sent, mail } = okMail();
    const store = fakeStore([lead(1, 7)]);
    await runDrip({ store, mail, now: T0, env: since });
    const again = await runDrip({ store, mail, now: T0, env: since });
    expect(sent).toHaveLength(1);
    expect(again.sent).toBe(0);
  });

  it("loses a race gracefully: a step claimed elsewhere is not sent twice", async () => {
    const { sent, mail } = okMail();
    const store = fakeStore([lead(1, 7)]);
    store.sentSteps = async () => new Map(); // we do not see the other run's claim...
    store.claims.add(`${lead(1, 7).id}:1`);     // ...but the unique key does
    expect((await runDrip({ store, mail, now: T0, env: since })).sent).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("stops for unsubscribed, finished-application and enrolled emails", async () => {
    const { sent, mail } = okMail();
    const store = fakeStore([lead(1, 7), lead(2, 7)], { stopped: ["p1@example.com"] });
    const r = await runDrip({ store, mail, now: T0, env: since });
    expect(sent.map((m) => m.to)).toEqual(["p2@example.com"]);
    expect(r.skippedStopped).toBe(1);
    expect(store.claims.has(`${lead(1, 7).id}:1`)).toBe(false);
  });

  it("does not mail a lead created before DRIP_SINCE (no backfill)", async () => {
    const { sent, mail } = okMail();
    const r = await runDrip({ store: fakeStore([lead(1, 7)]), mail, now: T0, env: { ...env, DRIP_SINCE: "2026-12-01T00:00:00Z" } });
    expect(r.sent).toBe(0); expect(sent).toHaveLength(0);
  });

  it("releases the claim when the send fails, so it retries next run", async () => {
    const store = fakeStore([lead(1, 7)]);
    const r = await runDrip({ store, mail: async () => false, now: T0, env: since });
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(store.claims.size).toBe(0);
    const { sent, mail } = okMail();
    await runDrip({ store, mail, now: T0, env: since });
    expect(sent).toHaveLength(1);
  });

  it("mails one address once per run even if it has two lead rows", async () => {
    const { sent, mail } = okMail();
    const r = await runDrip({ store: fakeStore([lead(1, 7, "dup@example.com"), lead(2, 7, "dup@example.com")]), mail, now: T0, env: since });
    expect(sent).toHaveLength(1); expect(r.sent).toBe(1);
  });

  it("includes quick-start leads and sends them the same drip", async () => {
    const { sent, mail } = okMail();
    const q = lead(5, 7, "quick@example.com", "application");
    const store = fakeStore([q]);
    const r = await runDrip({ store, mail, now: T0, env: since });
    expect(r.sent).toBe(1);
    expect(sent[0].to).toBe("quick@example.com");
    expect(store.claims.has(`${q.id}:1`)).toBe(true);
  });

  it("one drip per person: an address that is both an info request and a quick-start is mailed once, on the earlier lead's schedule", async () => {
    const { sent, mail } = okMail();
    const early = lead(1, 14, "both@example.com", "info_request");
    const late = lead(2, 7, "both@example.com", "application");
    const store = fakeStore([late, early], { claimed: [[early.id, 1]] });
    await runDrip({ store, mail, now: T0, env: since });
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toBe("What the core programme looks like"); // step 2 of the earlier lead
    expect(store.claims.has(`${late.id}:1`)).toBe(false);
  });

  it("each mail carries a working one-click unsubscribe (link + RFC 8058 POST url)", async () => {
    const { sent, mail } = okMail();
    await runDrip({ store: fakeStore([lead(1, 7)]), mail, now: T0, env: since, siteUrl: "https://x.test" });
    const token = signUnsubscribeToken(lead(1, 7).id, "sec");
    expect(sent[0].unsubscribeUrl).toBe(`https://x.test/unsubscribe?t=${encodeURIComponent(token)}`);
    expect(sent[0].unsubscribePostUrl).toBe(`https://x.test/api/unsubscribe?t=${encodeURIComponent(token)}`);
    expect(sent[0].html).toContain(sent[0].unsubscribeUrl);
  });
});
