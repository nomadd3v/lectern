// Page for `/apply`.
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { ApplicationForm } from "@/components/application-form";
import { parseLeadEventId } from "@/lib/meta-capi-payload";
import { LeadTracker } from "@/components/lead-tracker";
import { ApplyEntry } from "@/components/apply-entry";
import { QuickApply } from "@/components/quick-apply";
import { RequestInfo } from "@/components/request-info";
import { ManagedContent } from "@/components/managed-content";
import { Button } from "@/components/ui/button";
import { getProfile, viewingAsStudent } from "@/lib/auth";
import {
  applyEntryCopy,
  applySentCopy,
} from "@/lib/managed-content/pages/apply";
import { createClient } from "@/lib/supabase/server";
import { applyPreviewState } from "@/lib/preview";
import { PreviewBanner } from "@/components/preview-banner";
import { ApplicationOutcome } from "@/components/application-outcome";
import type { ApplicationInitial } from "@/components/application-form";
import { cookies } from "next/headers";
import { CAPABILITY_COOKIE, verifyCapability } from "@/lib/apply-capability";
import { getTenant } from "@/lib/tenant";

export const metadata = {
  title: "Apply — Example Seminary",
  description:
    "Apply to Example Seminary — equipping men and women called to vocational ministry. Start your application to Example Church's seminary in Anytown, SC.",
};

function Shell({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-4 px-6">
          <Link
            href="/"
            className="focus-ring flex items-center gap-2.5 rounded-md font-display text-lg font-black tracking-[-0.01em]"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
          <p className="text-xs text-muted-foreground max-sm:hidden">
            Questions?{" "}
            <a
              href="mailto:seminary@example.test"
              className="font-semibold text-primary-ink underline underline-offset-4"
            >
              seminary@example.test
            </a>
          </p>
        </div>
      </header>
      <main className="flex-1">
        <div className="mx-auto max-w-3xl px-6 py-12">{children}</div>
      </main>
    </div>
  );
}

/**
 * Public applicant dispatcher (ADR-011): signed-out visitors get the email
 * entry (magic link via startApplication); signed-in applicants get the
 * questionnaire, or a status panel once they've moved past draft.
 */
export default async function ApplyPage({
  searchParams,
}: {
  searchParams: Promise<{
    sent?: string;
    submitted?: string;
    eid?: string;
    amend?: string;
    amended?: string;
    continue?: string;
    email?: string;
    mc?: string;
    mcs?: string;
    preview?: string;
    started?: string;
    existing?: string;
    welcome?: string;
  }>;
}): Promise<React.ReactElement> {
  const {
    existing,
    sent,
    submitted,
    eid,
    amend,
    amended,
    continue: resume,
    email: resumeEmail,
    mc,
    mcs,
    preview,
    started,
    welcome,
  } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Admin preview (ADR-019). A signed-in admin otherwise falls straight through
  // to "you're already a member" and can never see what a visitor sees.
  const previewState = await applyPreviewState(preview);
  if (previewState) {
    const banner = <PreviewBanner active={previewState} path="/apply" />;
    if (previewState === "entry") {
      return (
        <Shell>
          {banner}
          <ManagedContent
            slug="apply-entry"
            path="/apply"
            subtree={applyEntryCopy({ entryForm: <ApplyEntry /> })}
          />
        </Shell>
      );
    }
    if (previewState === "sent") {
      return (
        <Shell>
          {banner}
          <ManagedContent slug="apply-sent" path="/apply" subtree={applySentCopy()} />
        </Shell>
      );
    }
    if (previewState === "form") {
      return (
        <Shell>
          {banner}
          <p className="eyebrow mb-2">Application</p>
          <h1 className="font-display text-[30px] font-black leading-[1.12] tracking-[-0.014em]">Your application</h1>
          <div className="mt-8">
            <ApplicationForm
              userId={user?.id ?? ""}
              email={user?.email ?? ""}
              preview
            />
          </div>
        </Shell>
      );
    }
    return (
      <Shell>
        {banner}
        <ApplicationOutcome state={previewState} name="Jane" />
      </Shell>
    );
  }

  // Preview-as-visitor edit mode: a signed-in admin never sees the signed-out
  // branches (they'd land on "already a member"), so ?mc=edit renders the
  // customer-facing states stacked, arming ONE at a time (?mcs=<slug>, the
  // editor saves per slug). <ManagedContent> re-verifies admin server-side;
  // for anyone else this whole block renders nothing and falls through.
  const editingProfile = mc === "edit" ? await getProfile() : null;
  const editing =
    editingProfile?.role === "admin" && !(await viewingAsStudent());
  if (editing) {
    const armed = mcs === "apply-sent" ? "apply-sent" : "apply-entry";
    return (
      <Shell>
        <div className="flex flex-col gap-10">
          <section>
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Visitor view — first visit
              {armed !== "apply-entry" && (
                <Link href="/apply?mc=edit&mcs=apply-entry" className="ml-2 underline">
                  arm this section
                </Link>
              )}
            </p>
            <ManagedContent
              slug="apply-entry"
              path="/apply"
              edit={armed === "apply-entry"}
              subtree={applyEntryCopy({ entryForm: <ApplyEntry /> })}
            />
          </section>
          <section className="border-t border-border pt-10">
            <p className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Visitor view — after the email is sent
              {armed !== "apply-sent" && (
                <Link href="/apply?mc=edit&mcs=apply-sent" className="ml-2 underline">
                  arm this section
                </Link>
              )}
            </p>
            <ManagedContent
              slug="apply-sent"
              path="/apply"
              edit={armed === "apply-sent"}
              subtree={applySentCopy()}
            />
          </section>
        </div>
      </Shell>
    );
  }

  if (!user) {
    // Quick-form continue (ADR-024). A valid, unexpired capability cookie for this tenant
    // (signature only, no database read; a dead one is reported by the actions, see ADR-024)
    // puts the full form on screen. Prefill comes from the cookie, i.e. only what this
    // visitor typed a moment ago, never from stored rows.
    const tenant = await getTenant();
    const cap = verifyCapability((await cookies()).get(CAPABILITY_COOKIE)?.value);
    if (submitted && !cap.ok) {
      return (
        <Shell>
          {submitted ? <LeadTracker eventId={parseLeadEventId(eid)} /> : null}
          <div className="mx-auto max-w-md text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
            <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Thanks — we&apos;ve got your application</h1>
            <p className="mt-2 text-muted-foreground">
              We emailed you a sign-in link. Open it any time to see where your application stands.
              Questions? Call (555) 010-0100.
            </p>
          </div>
        </Shell>
      );
    }
    if (cap.ok && tenant && cap.payload.t === tenant.id) {
      const q = cap.payload;
      return (
        <Shell>
          <p className="eyebrow mb-2">Application</p>
          <h1 className="font-display text-[30px] font-black leading-[1.12] tracking-[-0.014em]">Your application</h1>
          <p className="mt-2 text-muted-foreground">
            Thanks, {q.f} — we&apos;ve got your details. Finish the rest now (it takes a few minutes); your
            progress saves as you go and nothing is submitted until you click Submit. We also emailed
            a link to <strong>{q.e}</strong> so you can come back later on any device.
          </p>
          <div className="mt-8">
            <ApplicationForm
              capability
              userId=""
              email={q.e}
              initial={{
                firstName: q.f,
                lastName: q.l,
                email: q.e,
                answers: q.p ? { phone: q.p } : {},
              }}
            />
          </div>
        </Shell>
      );
    }
    // Existing applicants arriving from an email ("Upload your document"):
    // "Apply to Example Seminary — start your application" read as the wrong
    // page. Same magic link, but worded as signing back in, email pre-filled.
    if (resume && !sent) {
      return (
        <Shell>
          <div className="mx-auto max-w-md">
            <h1 className="font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Sign in to your application</h1>
            <p className="mt-3 text-muted-foreground">
              Enter the email you applied with and we&apos;ll send you a secure
              sign-in link. It takes you straight to your application, where you
              can upload your document.
            </p>
            <div className="mt-8">
              <ApplyEntry defaultEmail={resumeEmail} submitLabel="Email me a sign-in link" />
            </div>
            <p className="mt-6 text-sm text-muted-foreground">
              Already have a password?{" "}
              <Link href="/login?next=%2Fapply" className="underline underline-offset-4">
                Sign in here
              </Link>
              .
            </p>
          </div>
        </Shell>
      );
    }
    if (sent) {
      return (
        <Shell>
          <ManagedContent
            slug="apply-sent"
            path="/apply"
            subtree={applySentCopy()}
          />
        </Shell>
      );
    }
    // Quick start, existing account: the lead is saved; continuing needs a sign-in.
    if (started) {
      return (
        <Shell>
          <div className="mx-auto max-w-md text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
            {existing ? (
              <>
                <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Check your email</h1>
                <p className="mt-2 text-muted-foreground">
                  We emailed you a link to pick up where you left off. Open it on this device to continue your application.
                </p>
              </>
            ) : (
              <>
                <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Thanks — we&apos;ve got your details</h1>
                <p className="mt-2 text-muted-foreground">
                  Someone from Example Seminary will be in touch soon. We also emailed
                  you a link to finish the full application whenever you&apos;re ready.
                </p>
              </>
            )}
            {/* Never a dead end: the email may land late or in spam, and the
                visitor is usually inside the Facebook in-app browser. */}
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <a href="tel:+15550100100">
                <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">
                  Call us: (555) 010-0100
                </Button>
              </a>
              <Link href="/">
                <Button size="lg" variant="outline" className="rounded-full px-7">
                  Back to Example Seminary
                </Button>
              </Link>
            </div>
            <p className="mt-6 text-sm text-muted-foreground">
              Didn&apos;t get the email?{" "}
              <Link href="/apply?continue=1" className="underline underline-offset-4">
                Send me the link again
              </Link>
              .
            </p>
          </div>
        </Shell>
      );
    }
    // First visit (ad landing): the no-login quick form (quickStartApplication).
    // The email-only magic-link entry stays for returning applicants below.
    return (
      <Shell>
        <div className="mx-auto max-w-md">
          <h1 className="font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Apply to Example Seminary</h1>
          <p className="mt-3 text-muted-foreground">
            Start with the basics — it takes under a minute. Courses are 16 weeks. Start today, Recorded, $175.
            Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), $280.
            No diploma is required. Some of the reading is advanced and may be difficult
            without a high-school reading level.
          </p>
          {/* The three facts the ads promise, so the form isn't the first thing
              a cold visitor sees with no context (Clarity: 84 of 91 ad sessions
              left without a single tap). Figures match the landing page. */}
          <ul className="mt-5 flex flex-wrap gap-2 text-[13px] font-semibold">
            {["Start today: Recorded $175 per course", "Live $280 from March 2027", "No diploma required"].map((t) => (
              <li key={t} className="rounded-full border border-border bg-[var(--g-chip)] px-3 py-1.5">
                {t}
              </li>
            ))}
          </ul>
          <div className="mt-8">
            <QuickApply />
          </div>
          <p className="mt-6 text-sm text-muted-foreground">
            Already started an application?{" "}
            <Link href="/apply?continue=1" className="underline underline-offset-4">
              Email me a sign-in link
            </Link>
            .
          </p>
          <div className="mt-10 border-t border-border pt-8">
            <RequestInfo id="request-info" />
          </div>
        </div>
      </Shell>
    );
  }

  // Scoped to the caller — see the same guard in lib/actions/applications.ts.
  // Staff can SELECT every application under RLS, so unscoped this page showed
  // an admin another applicant's status as if it were their own.
  const { data: application } = await supabase
    .from("applications")
    .select("*")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (application && application.status !== "draft") {
    const outcome =
      application.status === "submitted"
        ? "submitted"
        : application.status === "accepted"
          ? "accepted"
          : "rejected";
    const answers = (application.answers ?? {}) as Record<string, unknown>;

    // Amend mode: reopen the form pre-filled from the stored answers so the
    // applicant can revise a bare-bones submission without losing access.
    if (amend && outcome !== "rejected") {
      const sig = (answers.signature ?? {}) as { name?: string };
      return (
        <Shell>
          <h1 className="font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">Update your application</h1>
          <div className="mt-8">
            <ApplicationForm
              userId={user.id}
              email={application.email ?? user.email ?? ""}
              mode="amend"
              initial={{
                firstName: typeof answers.firstName === "string" ? answers.firstName : "",
                lastName: typeof answers.lastName === "string" ? answers.lastName : "",
                email: application.email ?? user.email ?? "",
                educationLevel:
                  (application.education_level as ApplicationInitial["educationLevel"]) ?? "",
                heardAbout: application.heard_about ?? "",
                answers,
                signatureName: sig.name ?? "",
              }}
            />
          </div>
        </Shell>
      );
    }

    return (
      <Shell>
        {amended ? (
          <div className="mx-auto mb-6 max-w-md rounded-md border border-success/40 bg-success/10 p-3 text-center text-sm">
            Your changes have been saved — thank you.
          </div>
        ) : null}
        {submitted ? <LeadTracker eventId={parseLeadEventId(eid)} /> : null}
        <ApplicationOutcome
          state={outcome}
          name={application.full_name ?? "there"}
          justSubmitted={Boolean(submitted)}
          amendHref={outcome === "rejected" ? undefined : "/apply?amend=1"}
        />
      </Shell>
    );
  }

  // An already-approved member (existing student/staff) doesn't need to apply.
  const profile = await getProfile();
  if (profile?.status === "approved") {
    return (
      <Shell>
        <div className="mx-auto max-w-md text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
          <h1 className="mt-4 font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">You&apos;re already a member</h1>
          <p className="mt-2 text-muted-foreground">
            Your account already has access to Example Seminary — no application
            needed.
          </p>
          <Link href="/dashboard" className="mt-6 inline-block">
            <Button>Go to dashboard</Button>
          </Link>
        </div>
      </Shell>
    );
  }

  // A quick-start draft pre-fills the basics it already collected.
  const draft = (application?.answers ?? {}) as Record<string, unknown>;
  const str = (v: unknown): string => (typeof v === "string" ? v : "");
  return (
    <Shell>
      {welcome ? (
        <div className="mb-6 rounded-md border border-success/40 bg-success/10 p-3 text-sm">
          Thanks — we&apos;ve got your details and will be in touch. Finish the
          rest now (it takes a few minutes), or come back any time from the link we emailed you.
        </div>
      ) : null}
      <p className="eyebrow mb-2">Application</p>
      <h1 className="font-display text-[30px] font-black leading-[1.12] tracking-[-0.014em]">Your application</h1>
      <p className="mt-2 text-muted-foreground">
        Only the fields marked Required are needed; the rest is optional. Your
        progress saves as you go, and nothing is submitted until you click Submit
        at the end.
      </p>
      <div className="mt-8">
        <ApplicationForm
          userId={user.id}
          email={user.email ?? ""}
          initial={
            application
              ? {
                  firstName: str(draft.firstName),
                  lastName: str(draft.lastName),
                  email: application.email ?? user.email ?? "",
                  educationLevel:
                    (application.education_level as ApplicationInitial["educationLevel"]) ?? "",
                  heardAbout: application.heard_about ?? "",
                  signatureName: str(draft.signatureName),
                  answers: draft,
                }
              : undefined
          }
        />
      </div>
    </Shell>
  );
}
