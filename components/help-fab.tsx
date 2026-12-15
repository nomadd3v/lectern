// Component: help fab.
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Compass, MessageSquare, Sparkles, X, Lightbulb, AlertCircle, HelpCircle, Loader2, CheckCircle2 } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { submitFeedback } from "@/lib/actions/feedback";

/**
 * Help & feedback FAB (ADR-013b) — mounted once in the (app) layout, admin-only.
 * A corner button opens a small menu: a guided tour (spotlight coach-marks over
 * [data-tour] targets), a feedback panel (idea/problem/question → submitFeedback),
 * and a plain "what's new" list. Written for the seminary staff: friendly, plain-language.
 * Dependency-free tour engine ported from the verified 2026-07-23 design mockup.
 */

type StaffRole = "admin" | "instructor";

type TourStep = {
  target: string | null; // CSS selector for a [data-tour] element; null = centered welcome
  kicker: string;
  title: string;
  body: string;
  /** Omitted = every staff role sees it (targets still must exist in the DOM). */
  roles?: StaffRole[];
};

const STEPS: TourStep[] = [
  {
    target: null,
    kicker: "Welcome",
    title: "Welcome to Example Seminary",
    body: "This is your seminary portal — everything for classes, students, and applications lives here. Let's take a quick look around. It takes about two minutes, and you can leave any time.",
  },
  {
    target: '[data-tour="dashboard"]',
    kicker: "Your dashboard",
    title: "Start your day here",
    body: "The dashboard greets you with what needs attention: new applications, how many students are active, and any assignments waiting to be graded.",
  },
  {
    target: '[data-tour="nav-applications"]',
    kicker: "Admissions",
    title: "Here's where you'll review who has applied",
    body: "When someone applies to the seminary, their application appears under Applications. You'll see everything they submitted on one page, then simply choose Accept or Decline — the portal emails them your decision automatically.",
  },
  {
    target: '[data-tour="nav-applications"]',
    kicker: "Payment link",
    title: "Send the payment link in one click",
    body: "After you accept someone, a “Send payment link” button appears right on their application. Click it and they get a friendly email linking to the Tuition & Billing page, where they pay for their course by card — the page then shows the date it was sent, so you always know it went out.",
  },
  {
    target: '[data-tour="nav-courses"]',
    kicker: "Teaching",
    title: "Your courses live here",
    body: "Each course holds its lessons in order — readings, videos, handouts, quizzes, and discussions. Students work through them week by week, and you can see how everyone is doing.",
  },
  {
    target: '[data-tour="nav-cohorts"]',
    kicker: "Terms",
    title: "Terms keep each semester together",
    body: "A term is a label for a group of courses. Tag a course with it so re-runs of the same course stay distinct on transcripts. This link appears once there is more than one term.",
  },
  {
    target: '[data-tour="nav-billing"]',
    kicker: "Tuition",
    title: "Tuition & Billing",
    body: "This is where students pay by card, per course, Recorded ($175 or 4 x $50) now, and Live ($280 or 4 x $75) from March 2027, in full or by installment. There is no registration fee. Card payments are recorded automatically; check and cash are recorded by the office.",
  },
  {
    target: '[data-tour="fab"]',
    kicker: "One last thing",
    title: "Tell us what you think",
    body: "This little purple button is always in the corner. Any time something feels confusing — or you have an idea — tap it and send a note. It goes straight to the team, and it genuinely shapes what gets built next.",
  },
];

const WHATS_NEW: { date: string; title: string; body: string }[] = [
  { date: "Dec 2026", title: "New tuition", body: "Courses are Recorded ($175, or 4 payments of $50) now; Live classes with Pastor Rivera ($280, or 4 payments of $75) begin in March 2027. Each payment unlocks the next four weeks of lessons. There is no registration fee and no diploma requirement. Existing paid students keep their access." },
  { date: "Sep 2026", title: "Pay by card", body: "Students can now pay the $99 registration fee or $240 course fees by card on the Tuition & Billing page. Card payments show up on the Payments page automatically." },
  { date: "Aug 2026", title: "One-click payment link", body: "After accepting an applicant, click “Send payment link” on their application — they get the $99 registration fee form by email, and the page shows when it was sent." },
  { date: "Aug 2026", title: "Instructors run admissions", body: "Instructors now review applications, approve students, and manage terms and the grading scale — no admin needed." },
  { date: "Jul 2026", title: "Apply and get in by email", body: "New students apply online, upload their diploma by phone, and hear back by email automatically when you accept or decline." },
  { date: "Jul 2026", title: "Registration & tuition", body: "A tuition & billing page is ready — students will pay their $99 registration and $240 course fees here once it's switched on." },
  { date: "Jul 2026", title: "This help button", body: "Take the tour, or send a note any time — it comes straight to the team." },
];

const TOUR_KEY = "lectern:tour:v1";
const KIND_META = {
  idea: { label: "Idea", Icon: Lightbulb },
  problem: { label: "Problem", Icon: AlertCircle },
  question: { label: "Question", Icon: HelpCircle },
} as const;
type Kind = keyof typeof KIND_META;

export function HelpFab({
  firstName,
  role = "admin",
}: {
  firstName?: string;
  role?: StaffRole;
}): React.ReactElement {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [panel, setPanel] = useState<"feedback" | "whatsnew" | null>(null);

  // Tour state: -1 = off. `visibleSteps` = the steps whose targets exist right now.
  const [tourStep, setTourStep] = useState(-1);
  const [visibleSteps, setVisibleSteps] = useState<TourStep[]>(STEPS);
  const spotRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Feedback state.
  const [kind, setKind] = useState<Kind>("idea");
  const [message, setMessage] = useState("");
  const [includePage, setIncludePage] = useState(true);
  const [fbStatus, setFbStatus] = useState<"idle" | "sending" | "sent">("idle");
  const [fbError, setFbError] = useState<string | null>(null);

  const closeAll = useCallback(() => {
    setMenuOpen(false);
    setPanel(null);
  }, []);

  const startTour = useCallback(() => {
    closeAll();
    // Scope per role (explicit `roles` list), then to what's actually on
    // screen — nav visibility already differs by role, so both filters matter.
    setVisibleSteps(
      STEPS.filter(
        (s) =>
          (!s.roles || s.roles.includes(role)) &&
          (!s.target || document.querySelector(s.target))
      )
    );
    setTourStep(0);
  }, [closeAll, role]);

  const endTour = useCallback(() => {
    setTourStep(-1);
    try {
      localStorage.setItem(TOUR_KEY, JSON.stringify({ done: new Date().toISOString() }));
    } catch {
      /* private mode — fine */
    }
  }, []);

  // Auto-offer the welcome step once per admin (first visit, no prior record).
  // Must be an effect (not a state initializer) so SSR renders "off" and the
  // client opens it post-hydration — no mismatch.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional mount-time auto-open
      if (!localStorage.getItem(TOUR_KEY)) startTour();
    } catch {
      /* ignore */
    }
  }, [startTour]);

  // Position the spotlight + card for the current step (imperative, like the mockup).
  useLayoutEffect(() => {
    if (tourStep < 0) return;
    const steps = visibleSteps;
    const step = steps[tourStep];
    const spot = spotRef.current;
    const card = cardRef.current;
    if (!step || !spot || !card) return;

    const place = (): void => {
      const el = step.target ? document.querySelector(step.target) : null;
      if (!el) {
        // centered welcome
        spot.style.opacity = "0";
        card.style.left = `${Math.max(16, (innerWidth - card.offsetWidth) / 2)}px`;
        card.style.top = `${Math.max(16, (innerHeight - card.offsetHeight) / 2 - 20)}px`;
        return;
      }
      spot.style.opacity = "1";
      const pad = 6;
      const r = el.getBoundingClientRect();
      spot.style.left = `${r.left - pad}px`;
      spot.style.top = `${r.top - pad}px`;
      spot.style.width = `${r.width + pad * 2}px`;
      spot.style.height = `${r.height + pad * 2}px`;
      const cw = card.offsetWidth || 340;
      const ch = card.offsetHeight || 220;
      const gap = 18;
      let left = r.right + gap;
      let top = r.top + r.height / 2 - ch / 2;
      if (left + cw > innerWidth - 16) left = r.left - gap - cw; // flip to left
      if (left < 16) {
        // below the target instead
        left = Math.min(r.left, innerWidth - cw - 16);
        top = r.bottom + gap;
      }
      card.style.left = `${Math.max(16, Math.min(left, innerWidth - cw - 16))}px`;
      card.style.top = `${Math.max(16, Math.min(top, innerHeight - ch - 16))}px`;
    };
    place();
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [tourStep, visibleSteps]);

  // Keyboard: Esc closes tour/menu/panel; arrows move the tour.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        if (tourStep >= 0) endTour();
        else closeAll();
      }
      if (tourStep >= 0) {
        if (e.key === "ArrowRight") setTourStep((s) => Math.min(visibleSteps.length - 1, s + 1));
        if (e.key === "ArrowLeft") setTourStep((s) => Math.max(0, s - 1));
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [tourStep, endTour, closeAll, visibleSteps.length]);

  async function sendFeedback(): Promise<void> {
    if (message.trim().length < 3) {
      setFbError("Please add a little more detail.");
      return;
    }
    setFbStatus("sending");
    setFbError(null);
    const res = await submitFeedback({
      kind,
      message: message.trim(),
      pagePath: includePage ? pathname : undefined,
    });
    if (res?.error) {
      setFbStatus("idle");
      setFbError(res.error);
      return;
    }
    setFbStatus("sent");
    setMessage("");
  }

  const steps = visibleSteps;
  const step = tourStep >= 0 ? steps[tourStep] : null;
  const isLast = tourStep === steps.length - 1;

  return (
    <div className="print:hidden">
      {/* ── FAB + menu ─────────────────────────────────────────── */}
      <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 md:bottom-5 md:right-5 z-50 flex flex-col items-end gap-3">
        {menuOpen && (
          <div className="w-64 overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
            <div className="border-b border-border px-4 py-3 text-sm">
              <span className="font-semibold">Hi {firstName || "there"} 👋</span>{" "}
              <span className="text-muted-foreground">How can we help?</span>
            </div>
            <MenuItem Icon={Compass} title="Take the tour" sub="A 2-minute walk through the portal" onClick={startTour} />
            <MenuItem Icon={MessageSquare} title="Send feedback" sub="An idea, a problem, or a question" onClick={() => { setMenuOpen(false); setPanel("feedback"); setFbStatus("idle"); }} />
            <MenuItem Icon={Sparkles} title="What's new" sub="Recent improvements to the portal" onClick={() => { setMenuOpen(false); setPanel("whatsnew"); }} />
          </div>
        )}
        <button
          type="button"
          data-tour="fab"
          aria-label={menuOpen ? "Close help menu" : "Help & feedback"}
          onClick={() => (menuOpen ? closeAll() : setMenuOpen(true))}
          className="relative flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-primary to-[#3d0bb0] shadow-lg transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {menuOpen ? (
            <X className="h-6 w-6 text-white" />
          ) : (
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white">
              <BrandMark className="h-8 w-8" />
            </span>
          )}
        </button>
      </div>

      {/* ── Feedback panel ─────────────────────────────────────── */}
      {panel === "feedback" && (
        <div className="fixed inset-0 z-50 flex items-end justify-end p-5 sm:items-center" onClick={closeAll}>
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3 bg-gradient-to-br from-primary to-[#3d0bb0] px-5 py-4 text-white">
              <div>
                <h3 className="text-base font-semibold">Send feedback</h3>
                <p className="text-xs text-white/80">It goes straight to the portal team.</p>
              </div>
              <button type="button" aria-label="Close" onClick={closeAll} className="text-white/80 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>

            {fbStatus === "sent" ? (
              <div className="flex flex-col items-center gap-3 px-6 py-8 text-center">
                <CheckCircle2 className="h-10 w-10 text-success" />
                <p className="font-semibold">Thank you{firstName ? `, ${firstName}` : ""}!</p>
                <p className="text-sm text-muted-foreground">Your note is on its way. It really does shape what gets built next.</p>
                <div className="mt-1 flex gap-2">
                  <button type="button" onClick={() => setFbStatus("idle")} className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">Send another</button>
                  <button type="button" onClick={closeAll} className="rounded-lg bg-primary px-3 py-1.5 text-sm text-primary-foreground">Done</button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3 px-5 py-4">
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(KIND_META) as Kind[]).map((k) => {
                    const { label, Icon } = KIND_META[k];
                    const active = kind === k;
                    return (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setKind(k)}
                        aria-pressed={active}
                        className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-xs font-medium transition ${active ? "border-primary bg-primary/10 text-primary" : "border-border hover:bg-muted"}`}
                      >
                        <Icon className="h-4 w-4" />
                        {label}
                      </button>
                    );
                  })}
                </div>
                <textarea
                  value={message}
                  onChange={(e) => { setMessage(e.target.value); setFbError(null); }}
                  rows={4}
                  placeholder="What's on your mind?"
                  className="w-full resize-none rounded-lg border border-border bg-card px-3 py-2 text-sm focus:border-primary focus:outline-none"
                />
                {fbError && <p className="text-xs text-destructive">{fbError}</p>}
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input type="checkbox" checked={includePage} onChange={(e) => setIncludePage(e.target.checked)} className="accent-primary" />
                  Include the page I&apos;m on ({pathname})
                </label>
                <button
                  type="button"
                  onClick={sendFeedback}
                  disabled={fbStatus === "sending"}
                  className="flex items-center justify-center gap-2 rounded-lg bg-primary py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-70"
                >
                  {fbStatus === "sending" ? <><Loader2 className="h-4 w-4 animate-spin" /> Sending…</> : "Send feedback"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── What's new panel ───────────────────────────────────── */}
      {panel === "whatsnew" && (
        <div className="fixed inset-0 z-50 flex items-end justify-end p-5 sm:items-center" onClick={closeAll}>
          <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-border bg-card shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between bg-gradient-to-br from-primary to-[#3d0bb0] px-5 py-4 text-white">
              <h3 className="text-base font-semibold">What&apos;s new</h3>
              <button type="button" aria-label="Close" onClick={closeAll} className="text-white/80 hover:text-white"><X className="h-5 w-5" /></button>
            </div>
            <ul className="flex flex-col divide-y divide-border">
              {WHATS_NEW.map((w, i) => (
                <li key={i} className="px-5 py-3">
                  <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{w.date}</div>
                  <div className="text-sm font-semibold">{w.title}</div>
                  <div className="text-sm text-muted-foreground">{w.body}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* ── Tour layer ─────────────────────────────────────────── */}
      {step && (
        <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Guided tour">
          {/* Spotlight cutout via a huge box-shadow; the ring highlights the target. */}
          <div
            ref={spotRef}
            className="pointer-events-none absolute rounded-lg transition-all duration-300"
            style={{
              boxShadow: step.target
                ? "0 0 0 9999px rgba(31,38,38,.55), 0 0 0 3px rgba(155,89,182,.9)"
                : "0 0 0 9999px rgba(31,38,38,.55)",
            }}
          />
          <div
            ref={cardRef}
            className={`absolute w-[340px] max-w-[calc(100vw-32px)] rounded-2xl border border-border bg-card p-5 shadow-2xl ${step.target ? "" : "text-center"}`}
          >
            <button type="button" onClick={endTour} className="absolute right-4 top-3 text-xs text-muted-foreground hover:text-foreground">Skip tour</button>
            {!step.target && (
              <span className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-full bg-secondary">
                <BrandMark className="h-[52px] w-[52px]" />
              </span>
            )}
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-primary">{step.kicker}</div>
            <h2 className="mb-1.5 text-lg font-bold">{step.title}</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            <div className="mt-4 flex items-center gap-2">
              <div className="flex flex-1 gap-1.5">
                {steps.map((_, j) => (
                  <span key={j} className={`h-1.5 w-1.5 rounded-full ${j === tourStep ? "bg-primary" : "bg-border"}`} />
                ))}
              </div>
              {tourStep > 0 && (
                <button type="button" onClick={() => setTourStep((s) => Math.max(0, s - 1))} className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted">Back</button>
              )}
              <button
                type="button"
                onClick={() => (isLast ? endTour() : setTourStep((s) => Math.min(steps.length - 1, s + 1)))}
                className="rounded-lg bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground"
              >
                {tourStep === 0 ? "Show me around" : isLast ? "Finish" : "Next"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MenuItem({ Icon, title, sub, onClick }: { Icon: React.ElementType; title: string; sub: string; onClick: () => void }): React.ReactElement {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted">
      <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
      <span>
        <span className="block text-sm font-semibold">{title}</span>
        <span className="block text-xs text-muted-foreground">{sub}</span>
      </span>
    </button>
  );
}
