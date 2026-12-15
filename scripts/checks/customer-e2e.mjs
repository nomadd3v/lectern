// Customer (student) end-to-end check against a live deployment. Read-only from
// the student's side: it signs in, walks the public site, dashboard, a course
// and /billing, opens the course-fee checkout and proves the non-refundable
// checkbox gates the Pay button. It NEVER enters a card or submits a payment.
//
// Needs the throwaway lms-student-test account enrolled (active) in a course
// with billing_enabled on (Church History on prod). Tiers and installments, 2026-12-08:
// Live $280 or 4 x $75, Recorded $175 or 4 x $50, no registration fee.
//
// Run: BASE_URL=https://lms.example.edu node scripts/checks/customer-e2e.mjs
// Playwright comes from host-platform's node_modules if this repo has none.
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require("playwright"));
} catch {
  ({ chromium } = require(
    "./node_modules/playwright",
  ));
}

const BASE = process.env.BASE_URL ?? "https://lms.example.edu";
const EMAIL = "lms-student-test@example.test";
const PASSWORD = process.env.E2E_TEST_PASSWORD;
if (!PASSWORD) throw new Error("E2E_TEST_PASSWORD not set (never hardcode it)");
const FEE_COURSE = process.env.FEE_COURSE ?? "Church History";

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
try {
  // Public landing
  await page.goto(BASE, { waitUntil: "networkidle" });
  const landing = await page.locator("body").innerText();
  check("landing shows Live $280 and Recorded $175", landing.includes("$280") && landing.includes("$175"));
  check("landing shows the installment prices", landing.includes("$75") && landing.includes("$50"));
  check("landing no longer shows the retired $240 / $99 fees", !landing.includes("$240") && !landing.includes("$99"));
  check("landing states the reading advisory, not a requirement", /No diploma is required/i.test(landing) && !/HS diploma or GED|requires only a high school/i.test(landing));
  check("landing says fees are non-refundable", /non-refundable/i.test(landing));
  check("landing says 16 weeks per course", /16 weeks/.test(landing));
  check("landing mentions the live two-hour class", /two-hour/i.test(landing));
  // Format (2026-11): Mark records each class; students watch online on their own
  // schedule, recorded only, no in-person viewing (the client, 2026-11-09).
  check("landing says watch online", /watch[^.]{0,60}online|online[^.]{0,60}(schedule|convenience)/i.test(landing));
  check("landing mentions recorded classes", /recorded/i.test(landing));
  check("landing has no dates or days", !/monday|january|february|march|april|june|july|august|september|october|november|december/i.test(landing));
  check("landing has no prepay or annual price", !/prepay|\$100\/mo|\$1,200/i.test(landing));

  // Sign in
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill('input[name="email"]', EMAIL);
  await page.fill('input[name="password"]', PASSWORD);
  await Promise.all([
    page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }),
    page.locator('button[type="submit"]').first().click(),
  ]);
  check("student can sign in", !page.url().includes("/login"), page.url());

  // Dashboard
  await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle" });
  const dash = await page.locator("body").innerText();
  check("dashboard loads", /dashboard|courses/i.test(dash));
  check("dashboard has no stale live-online wording", !/live online|livestream/i.test(dash));

  // Billing
  await page.goto(`${BASE}/billing`, { waitUntil: "networkidle" });
  const bill = await page.locator("body").innerText();
  check("billing has no $99 registration fee", !bill.includes("$99"));
  check("billing offers Live and Recorded", /Live/.test(bill) && /Recorded/.test(bill));
  check("billing shows the tier prices", bill.includes("$280") && bill.includes("$175"));
  check("billing states fees are non-refundable", /non-refundable/i.test(bill));
  check(`billing lists ${FEE_COURSE} fee`, bill.includes(FEE_COURSE));
  check("billing does not bill Field Ed", !bill.includes("Field Ed"));
  check("billing has no monthly / prepay plans", !/monthly|prepay|\/mo\b/i.test(bill));

  const payCourse = page.getByRole("button", { name: /Pay \$\d/ }).first();
  check("a course Pay button is present", (await payCourse.count()) > 0);
  if ((await payCourse.count()) > 0 && (await payCourse.isEnabled())) {
    await payCourse.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor({ timeout: 10000 });
    const box = dialog.locator('input[type="checkbox"]');
    check("checkout shows non-refundable checkbox", (await box.count()) === 1);
    check("checkbox starts unchecked", !(await box.isChecked()));
    const submit = dialog.getByRole("button", { name: /pay/i }).last();
    check("Pay disabled until checkbox ticked", await submit.isDisabled());
    await box.check();
    // Don't assert enabled after ticking: it also waits on the card fields.
    // Stop here; no card is ever entered.
  }

  // Course page
  await page.goto(`${BASE}/courses`, { waitUntil: "networkidle" });
  const link = page.getByRole("link", { name: /Field Ed/ }).first();
  if ((await link.count()) > 0) {
    // Card links are client-side; go to the href directly so the wait is real.
    await page.goto(new URL(await link.getAttribute("href"), BASE).href, {
      waitUntil: "networkidle",
    });
    const course = await page.locator("body").innerText();
    // The recorded copy only renders on a course with no lessons
    // yet, so assert the absence of the retired live-online wording instead.
    check("course page loads", /lessons|resources/i.test(course));
    check("course page has no stale live-online wording", !/live online|livestream/i.test(course));
  } else {
    check("Field Ed link on /courses", false);
  }
} catch (e) {
  check("run completed without error", false, String(e).slice(0, 200));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
