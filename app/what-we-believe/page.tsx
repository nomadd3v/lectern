// Page for `/what-we-believe`.
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Button } from "@/components/ui/button";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

export const metadata = {
  title: "What We Believe — Example Seminary",
  description:
    "The doctrinal framework the institution teaches within.",
  alternates: { canonical: `${SITE_URL}/what-we-believe` },
};

/**
 * Statement-of-faith page. Applicants must affirm on the application that they
 * have read it. The entries below are placeholders: a deployment replaces them
 * with the institution's own statement.
 */
const BELIEFS = [
  {
    heading: "Section one",
    body: "Placeholder text. Replace with the first article of the institution's statement of faith.",
  },
  {
    heading: "Section two",
    body: "Placeholder text. Replace with the second article of the institution's statement of faith.",
  },
] as const;

export default function WhatWeBelievePage(): React.ReactElement {
  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-6">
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
        <div className="mx-auto max-w-3xl px-6 py-12">
          <h1 className="text-4xl font-extrabold tracking-[-0.035em]">What We Believe</h1>
          <blockquote className="mt-6 border-l-4 border-primary pl-4 text-lg italic text-muted-foreground">
            &ldquo;What comes into our minds when we think about God is the most
            important thing about us.&rdquo;
            <footer className="mt-1 text-sm not-italic">— A.W. Tozer</footer>
          </blockquote>

          <h2 className="mt-10 text-xl font-extrabold tracking-[-0.02em]">Core Beliefs</h2>
          <p className="mt-3 text-muted-foreground">
            The following are the core beliefs of Example Seminary based on the
            foundational truths taught in the Bible. All of our teaching and
            ministry is rooted in and flows out of these biblical doctrines.
          </p>

          <div className="mt-8 flex flex-col gap-7">
            {BELIEFS.map((belief) => (
              <section key={belief.heading} className="glass-card p-6">
                <h3 className="text-lg font-extrabold tracking-[-0.02em] text-primary">
                  {belief.heading}
                </h3>
                <p className="mt-1.5 leading-relaxed">{belief.body}</p>
              </section>
            ))}
          </div>

          <p className="mt-12 border-t border-border pt-6 text-sm text-muted-foreground">
            Example Seminary teaches within this doctrinal framework. These are
            the core beliefs of Example Church — read them on the church site at{" "}
            <a
              href="https://example.edu/what-we-believe"
              className="text-primary underline"
            >
              example.edu/what-we-believe
            </a>
            .
          </p>

          {/* Same closing card as /program: a visitor who read this far
              shouldn't have to scroll back up to find the apply button. */}
          <div className="glass-card mt-10 p-6 text-center">
            <h2 className="font-display text-xl font-black">Ready to apply?</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Applicants affirm they have read this statement and can study
              within it. No diploma is required.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link href="/apply">
                <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">Start your application</Button>
              </Link>
              <Link href="/program">
                <Button size="lg" variant="outline" className="rounded-full">
                  Core programme
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-border bg-[var(--g-band)] py-6 text-center text-sm text-muted-foreground">
        Example Church · 100 Main Street, Anytown, ST · example.edu ·{" "}
        <Link href="/privacy" className="underline underline-offset-4 hover:text-primary">
          Privacy
        </Link>
      </footer>
    </div>
  );
}
