// Unit tests for drip render.
import { describe, expect, it } from "vitest";
import { CHURCH_ADDRESS, DRIP_COPY, ctaUrl, renderDripEmail } from "./drip-render";
import { DRIP_STEPS } from "./drip";

const base = { firstName: "Jane", siteUrl: "https://lms.example.edu", unsubscribeUrl: "https://lms.example.edu/unsubscribe?t=abc" };

describe("drip emails", () => {
  for (const step of DRIP_STEPS) {
    it(`step ${step} carries the unsubscribe link and the church postal address (CAN-SPAM)`, () => {
      const { html, text, subject } = renderDripEmail({ step, ...base });
      expect(subject).toBe(DRIP_COPY[step].subject);
      expect(html).toContain(`href="${base.unsubscribeUrl}"`);
      expect(html).toContain("100 Main Street, Anytown, ST 00000");
      expect(text).toContain(base.unsubscribeUrl);
      expect(text).toContain(CHURCH_ADDRESS);
    });
    it(`step ${step} has an honest, non-deceptive subject and a link into the site`, () => {
      const { html } = renderDripEmail({ step, ...base });
      expect(html).toContain(`href="${ctaUrl(step, base.siteUrl)}"`);
      expect(DRIP_COPY[step].subject).not.toMatch(/re:|fwd:|!|free|last chance|urgent/i);
    });
  }

  it("escapes the lead's name", () => {
    const { html } = renderDripEmail({ step: 1, ...base, firstName: `<img src=x onerror=1>` });
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });
  it("falls back to 'there' with no name", () => {
    expect(renderDripEmail({ step: 1, ...base, firstName: " " }).html).toContain("Hi there,");
  });

  it("names no instructor (Prof. Rivera leaves after Jan 1; recorded material stays)", () => {
    for (const s of DRIP_STEPS) {
      const { html, text, subject } = renderDripEmail({ step: s, ...base });
      expect(`${subject} ${html} ${text} ${DRIP_COPY[s].preheader}`).not.toMatch(/prof\. rivera|professor|adjunct|taught by/i);
    }
  });

  it("states only facts that are on the live site", () => {
    const all = DRIP_STEPS.map((s) => renderDripEmail({ step: s, ...base }).text).join("\n");
    expect(all).toContain("16 weeks");
    expect(all).toContain("recorded");
    expect(all).toContain("$280");
    expect(all).toContain("$175");
    expect(all).not.toMatch(/\$240|\$99|registration fee once/i);
    // no dates, no invented diploma name
    // (the one date allowed is the Live opening, "March 2027", decided 2026-12-10)
    expect(all.replaceAll(/march 2027/gi, "")).not.toMatch(/january|february|march|april|may \d|june|july|august|september|october|november|december|202\d/i);
    expect(all).toContain("not currently accredited");
    // no evening/day promises, no invented claims
    expect(all).not.toMatch(/evening|tuesday|monday|accredited by|guarantee|scholarship|discount/i);
    // the advisory is allowed; stating an education REQUIREMENT is not
    expect(all).not.toMatch(/(requires?|required|must (have|hold)|need(s)? (a|an))[^.]{0,40}(diploma|ged|degree)/i);
  });
});

describe("welcome email (same day, Request info)", () => {
  it("greets by name, links to the program page and the application, and carries the unsubscribe link", async () => {
    const { renderWelcomeEmail, WELCOME_COPY } = await import("./drip-render");
    const r = renderWelcomeEmail({ firstName: "Jane", siteUrl: "https://s.example", unsubscribeUrl: "https://s.example/unsubscribe?t=x" });
    expect(r.subject).toBe(WELCOME_COPY.subject);
    expect(r.html).toContain("Hi Jane,");
    expect(r.html).toContain('href="https://s.example/program"');
    expect(r.html).toContain('href="https://s.example/apply"');
    expect(r.html).toContain("https://s.example/unsubscribe?t=x");
    expect(r.html).not.toContain("{{");
    expect(r.text).toContain("https://s.example/apply");
    expect(r.text).toContain("Unsubscribe: https://s.example/unsubscribe?t=x");
    expect(`${r.subject} ${r.html}`).not.toMatch(/prof\. rivera|taught by|accredited by|guarantee|discount/i);
  });
});
