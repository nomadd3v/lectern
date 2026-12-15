// Default editable copy for the auth page (overridable by staff via managed content).
import Link from "next/link";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";

/**
 * Static, managed copy for the two front-door pages, /login and /signup.
 *
 * These render for signed-out visitors, so the copy is served to `anon` —
 * migration 022's `grant select to anon` on managed_pages is what makes an
 * admin's edit visible to the public, not just in edit mode.
 *
 * The form fields themselves ride in <Slot> (they carry server actions and
 * client state); their <Label> text is inside that slot and therefore NOT
 * managed. The submit captions are AuthForm's `submitLabel` prop — props are
 * never walked, only children — so those stay code too.
 */

/**
 * The plum brand panel on the left of both auth pages (≥lg). Built by a plain
 * function so its strings land inline in each page's element tree — the
 * managed-content walker sees them as ordinary children of each slug.
 */
function authAside(): ReactNode {
  return (
    <div className="relative m-4 hidden overflow-hidden rounded-[28px] border border-[var(--g-card-line)] g-photo-panel px-12 py-12 text-foreground shadow-[var(--g-shadow)] lg:flex lg:flex-col">
      <Link
        href="/"
        className="focus-ring flex w-fit items-center gap-3 rounded-md font-display text-[19px] font-black tracking-[-0.01em] text-foreground"
      >
        <BrandMark plate className="h-10 w-10" />
        Example Seminary
      </Link>
      <div className="my-auto flex max-w-md flex-col gap-4 py-12">
        <p className="text-[11.5px] font-bold uppercase tracking-[0.12em] text-foreground-soft">
          Example Church · Anytown, SC
        </p>
        <p className="font-display text-[38px] font-black leading-[1.08] tracking-[-0.018em] text-foreground">
          Rigorous theological training for the work God has called you to.
        </p>
        <p className="text-[15.5px] leading-relaxed text-foreground-soft">
          Courses, assignments, discussions and grades for Example Seminary
          students and faculty.
        </p>
      </div>
      <p className="text-xs text-muted-foreground">100 Main Street · example.edu</p>
    </div>
  );
}

export function loginCopy(opts?: { formSlot?: ReactNode }): ReactNode {
  const { formSlot } = opts ?? {};

  return (
    <div className="glass grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <GlassBackdrop />
      {authAside()}
      <div className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <Link
            href="/"
            className="focus-ring mb-8 flex w-fit items-center gap-2.5 rounded-md font-display text-lg font-black lg:hidden"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
          <p className="eyebrow mb-2">Welcome back</p>
          <h1 className="mb-1.5 font-display text-[30px] font-black leading-[1.12] tracking-[-0.014em]">
            Sign in
          </h1>
          <p className="mb-7 text-[15px] text-muted-foreground">
            Use the email your seminary account was created with.
          </p>
          <Slot node={formSlot} />
          <div className="mt-7 border-t border-border pt-4">
            <p className="text-sm text-muted-foreground">
              New to the seminary?{" "}
              <Link
                href="/apply"
                className="font-bold text-primary-ink underline decoration-primary-ink/30 underline-offset-4 hover:decoration-primary-ink"
              >
                Start your application →
              </Link>
            </p>
            <p className="mt-1.5 text-xs text-muted-foreground">
              Staff and faculty:{" "}
              <Link href="/signup" className="text-primary-ink underline underline-offset-2">
                create an account
              </Link>{" "}
              — an administrator approves it before first use.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function signupCopy(opts?: { formSlot?: ReactNode }): ReactNode {
  const { formSlot } = opts ?? {};

  return (
    <div className="glass grid min-h-screen lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <GlassBackdrop />
      {authAside()}
      <div className="flex items-center justify-center px-5 py-10 sm:px-8">
        <div className="w-full max-w-[400px]">
          <Link
            href="/"
            className="focus-ring mb-8 flex w-fit items-center gap-2.5 rounded-md font-display text-lg font-black lg:hidden"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
          <p className="eyebrow mb-2">Staff &amp; faculty</p>
          <h1 className="mb-1.5 font-display text-[30px] font-black leading-[1.12] tracking-[-0.014em]">
            Create an account
          </h1>
          <p className="mb-4 text-[15px] text-muted-foreground">
            An administrator reviews and approves every new account before it
            can be used.
          </p>
          <p className="mb-6 rounded-xl border border-info-ink/20 bg-info-soft px-4 py-3 text-sm text-info-ink">
            Applying to study at the seminary?{" "}
            <Link href="/apply" className="font-semibold underline">
              Start your application
            </Link>{" "}
            instead — this form does not apply you to the program.
          </p>
          <Slot node={formSlot} />
          <p className="mt-6 border-t border-border pt-4 text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-primary-ink underline underline-offset-4">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
