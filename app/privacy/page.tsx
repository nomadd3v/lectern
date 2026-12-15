// Page for `/privacy`.
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Button } from "@/components/ui/button";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

export const metadata = {
  title: "Privacy — Example Seminary",
  description:
    "What Example Seminary collects, why, who sees it, and how to opt out of analytics or ask us to delete your information.",
  alternates: { canonical: `${SITE_URL}/privacy` },
};

const ext = "underline underline-offset-4 hover:text-primary";

/** Plain-language privacy page (public). Keep it short and true. */
export default function PrivacyPage(): React.ReactElement {
  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-[-0.02em]"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
          <Link href="/apply">
            <Button size="sm" className="glass-accent rounded-full px-4 font-bold hover:bg-[#6d2ff7]">Apply</Button>
          </Link>
        </div>
      </header>

      <main className="flex-1">
        <div className="mx-auto max-w-2xl px-6 py-14">
          <h1 className="font-display text-3xl font-black tracking-[-0.02em]">Privacy</h1>
          <p className="mt-2 text-sm text-muted-foreground">November 2026</p>

          <div className="glass-card mt-8 flex flex-col gap-8 p-6 text-[15px] leading-relaxed">
            <section>
              <h2 className="font-display text-lg font-black">Who we are</h2>
              <p className="mt-2">
                Example Seminary is a ministry of Example Church, 100 Main Street,
                Anytown, SC 00000. Questions about this page:{" "}
                <a href="mailto:seminary@example.test" className={ext}>seminary@example.test</a>{" "}
                or <a href="tel:+15550100100" className={ext}>(555) 010-0100</a>.
              </p>
            </section>

            <section>
              <h2 className="font-display text-lg font-black">What we collect</h2>
              <p className="mt-2">
                When you apply or create an account we collect what you give us:
                your name, email address, education level, the answers and
                documents in your application (for example a transcript),
                your church details if you share them, and your e-signature. Once you are a
                student we also keep your enrollments, coursework, grades and
                payment records. We use this to review applications, run classes,
                and contact you. We do not sell it.
              </p>
              <p className="mt-2">
                If you use the &quot;Request info&quot; form instead, we collect
                your name, email address and, if you choose to give it, your phone
                number, plus the ad or link you came from. We use it only to answer
                your questions and follow up about the seminary by email, phone or text, and you
                can ask us to stop at any time. Only seminary staff can see it.
              </p>
              <p className="mt-2">
                <strong>Follow-up emails.</strong> If you use the &quot;Request
                info&quot; form or the start-application form, you agree that we
                may contact you, and we may also send you a few short
                follow-up emails about the seminary, about one a week for three
                weeks. We stop if you finish applying. Every one has an
                unsubscribe link, and one click ends them.
              </p>
              <p className="mt-2">
                Only seminary staff who need it can see your application. If you
                came from one of our ads or links, we remember which one so we
                know what is working, and we keep your answer if you tell us how
                you heard about us.
              </p>
            </section>

            <section>
              <h2 className="font-display text-lg font-black">Payments</h2>
              <p className="mt-2">
                Card payments are handled by our card processor. Your card number
                is typed into the processor&apos;s secure fields and we never see
                or store it. We keep a record that a payment was made, the amount
                and its date.
              </p>
            </section>

            <section>
              <h2 className="font-display text-lg font-black">Cookies and analytics</h2>
              <p className="mt-2">
                We use cookies to keep you signed in and to remember which link
                brought you here. On our public pages (home, courses, what we
                believe, apply, and this page) we also use these tools to measure
                our ads and improve the site:
              </p>
              <ul className="mt-2 list-disc pl-5">
                <li>
                  <strong>Google Analytics</strong>, for visit and conversion counts.
                </li>
                <li>
                  <strong>Microsoft Clarity</strong>, which records sessions and
                  builds heatmaps so we can see where people get stuck. What you
                  type into forms is masked.
                </li>
                <li>
                  <strong>Meta Pixel</strong> (Facebook and Instagram), which tells
                  us when someone who saw an ad visits or applies. In your
                  browser it sends Meta page views and an application
                  &ldquo;lead&rdquo; signal, with none of your details.
                </li>
              </ul>
              <p className="mt-2">
                These tools do not run on the sign-in, billing or student pages.
              </p>
              <p className="mt-2">
                <strong>Server-side sharing with Meta.</strong> To measure our
                ads more reliably, when you submit an application or make a card
                payment our server also sends Meta a record of that event
                (Meta&apos;s Conversions API). It includes your email address and
                account ID in hashed (one-way scrambled) form, your IP address,
                your browser and device type, Meta&apos;s browser cookie
                identifiers if you have them, and, for a payment, the amount. It
                never includes your name, application answers, documents or card
                details. Meta uses it to match the event to ads and measure
                results, under its own privacy policy. Opting out of Meta ads
                (below) limits this matching.
              </p>
            </section>

            <section>
              <h2 className="font-display text-lg font-black">Opting out</h2>
              <p className="mt-2">
                You can block or delete cookies in your browser settings, or turn
                on a tracking blocker, and the site still works. Each provider
                also has its own opt-out:
              </p>
              <ul className="mt-2 list-disc pl-5">
                <li>
                  <a className={ext} href="https://tools.google.com/dlpage/gaoptout" rel="noopener noreferrer">
                    Google Analytics opt-out add-on
                  </a>
                </li>
                <li>
                  <a className={ext} href="https://account.microsoft.com/privacy" rel="noopener noreferrer">
                    Microsoft privacy dashboard
                  </a>{" "}
                  (Clarity also respects your browser&apos;s Do Not Track setting)
                </li>
                <li>
                  <a className={ext} href="https://www.facebook.com/adpreferences/ad_settings" rel="noopener noreferrer">
                    Meta ad settings
                  </a>
                </li>
              </ul>
            </section>

            <section>
              <h2 className="font-display text-lg font-black">Questions and deletion</h2>
              <p className="mt-2">
                To see, correct or delete the information we hold about you, email{" "}
                <a href="mailto:seminary@example.test" className={ext}>seminary@example.test</a>{" "}
                or call <a href="tel:+15550100100" className={ext}>(555) 010-0100</a>.
                We will confirm it is you and respond promptly. Some records, such
                as payments and grades for enrolled students, we may need to keep.
              </p>
            </section>
          </div>
        </div>
      </main>

      <footer className="border-t border-border bg-[var(--g-band)] py-6 text-center text-sm text-muted-foreground">
        Example Church · 100 Main Street, Anytown, ST · example.edu
      </footer>
    </div>
  );
}
