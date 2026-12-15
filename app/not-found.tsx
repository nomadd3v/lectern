// Not-found page.
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Button } from "@/components/ui/button";
import { getProfile } from "@/lib/auth";

/**
 * Root not-found. Signed-out visitors (a mistyped ad or email link) get the
 * branded shell with a way home and the apply button; a signed-in member gets
 * the dashboard link they expect. proxy.ts only sends app routes to /login, so
 * this page is what a stranger actually sees for a bad URL.
 */
export default async function NotFound(): Promise<React.ReactElement> {
  const profile = await getProfile().catch(() => null);

  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex h-16 max-w-3xl items-center px-6">
          <Link
            href="/"
            className="focus-ring flex items-center gap-2.5 rounded-md font-display text-lg font-black tracking-[-0.01em]"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
        </div>
      </header>
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <h1 className="font-display text-[28px] font-black leading-[1.15] tracking-[-0.012em]">
          Page not found
        </h1>
        <p className="max-w-md text-muted-foreground">
          That link doesn&apos;t go anywhere{profile ? ", or you don't have access to it" : ""}.
        </p>
        <div className="mt-2 flex flex-wrap justify-center gap-3">
          {profile ? (
            <Link href="/dashboard">
              <Button size="lg" className="rounded-full px-7">Back to dashboard</Button>
            </Link>
          ) : (
            <>
              <Link href="/apply">
                <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">
                  Apply to Example Seminary
                </Button>
              </Link>
              <Link href="/">
                <Button size="lg" variant="outline" className="rounded-full px-7">
                  Go to the home page
                </Button>
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
