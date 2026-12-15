// Page for `/wrong-tenant`.
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/actions/auth";
import { getTenant } from "@/lib/tenant";

export const metadata = { title: "Wrong site", robots: { index: false } };

/**
 * Landing for a signed-in user whose profile belongs to a different tenant than the host
 * they are on (assertHostTenant in lib/auth.ts). Deliberately plain: no tenant data and no
 * managed content, only a way to sign out and use the right account. The brand shell is
 * the same as every other signed-out screen so it doesn't read as a broken page; the
 * mark is not a link because every page on this host would bounce back here.
 */
export default async function WrongTenantPage(): Promise<React.ReactElement> {
  const tenant = await getTenant();
  return (
    <div className="glass flex min-h-screen items-center justify-center px-4">
      <GlassBackdrop />
      <main className="glass-card w-full max-w-md p-8">
        <div className="mb-6 flex items-center gap-2 font-display text-lg font-bold">
          <BrandMark plate className="h-9 w-9" />
          {tenant?.name ?? "Example Seminary"}
        </div>
        <h1 className="text-2xl font-semibold">This account belongs to a different site</h1>
        <p className="mt-3 text-muted-foreground">
          You are signed in with an account that is not registered with
          {tenant ? ` ${tenant.name}` : " this site"}. Sign out and sign in with the account you
          created here, or create a new one.
        </p>
        <form action={signOut} className="mt-6">
          <Button type="submit">Sign out</Button>
        </form>
      </main>
    </div>
  );
}
