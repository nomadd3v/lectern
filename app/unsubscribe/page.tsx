// Page for `/unsubscribe`.
import Link from "next/link";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { unsubscribeByToken } from "@/lib/drip-unsubscribe";

export const metadata = { title: "Unsubscribe — Example Seminary", robots: { index: false } };
export const dynamic = "force-dynamic";

/**
 * Landing page of the unsubscribe link in every drip email (ADR-023). Opening it IS the
 * unsubscribe: one click, no login, no form (CAN-SPAM). Safe to open twice.
 */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ t?: string }>;
}): Promise<React.ReactElement> {
  const { t } = await searchParams;
  const ok = await unsubscribeByToken(t);
  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <main className="flex flex-1 items-center justify-center px-6">
        <div className="max-w-md text-center">
          <BrandMark plate className="mx-auto h-12 w-12" />
          {ok ? (
            <>
              <h1 className="mt-6 font-display text-2xl font-black">You are unsubscribed</h1>
              <p className="mt-3 text-muted-foreground">
                We will not send you any more of these emails. If that was a mistake, you can ask
                for information again any time from the seminary site.
              </p>
            </>
          ) : (
            <>
              <h1 className="mt-6 font-display text-2xl font-black">That link did not work</h1>
              <p className="mt-3 text-muted-foreground">
                It may be incomplete or out of date. To stop these emails, write to{" "}
                <a className="underline underline-offset-4" href="mailto:seminary@example.test">seminary@example.test</a>{" "}
                and we will remove you.
              </p>
            </>
          )}
          <p className="mt-6 text-sm">
            <Link href="/" className="underline underline-offset-4">Back to Example Seminary</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
