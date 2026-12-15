// Default editable copy for the pending page (overridable by staff via managed content).
import Link from "next/link";
import { Hourglass, MailQuestion, ShieldX } from "lucide-react";
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Button } from "@/components/ui/button";

/**
 * Static, managed copy for /pending — the three states a not-yet-approved
 * account can be in. All three flags default to true so the manifest carries
 * every state's copy; the page passes the one real condition at render time.
 *
 * The two interpolated sentences keep their dynamic halves in <Slot> (the
 * signed-in email, the applicant's first name) so the surrounding wording
 * stays editable without breaking the interpolation.
 */
export function pendingCopy(opts?: {
  showRequestAccess?: boolean;
  emailSlot?: ReactNode;
  requestFormSlot?: ReactNode;
  showAwaiting?: boolean;
  nameSlot?: ReactNode;
  showRejected?: boolean;
  signOutSlot?: ReactNode;
}): ReactNode {
  const {
    showRequestAccess = true,
    emailSlot,
    requestFormSlot,
    showAwaiting = true,
    nameSlot,
    showRejected = true,
    signOutSlot,
  } = opts ?? {};

  return (
    <div className="glass flex min-h-screen items-center justify-center px-4">
      <GlassBackdrop />
      <div className="glass-card w-full max-w-md p-8 text-center">
        <div className="mb-6 flex items-center justify-center gap-2 font-display text-lg font-bold">
          <BrandMark plate className="h-9 w-9" />
          Example Seminary
        </div>

        {showRequestAccess && (
          <>
            <MailQuestion className="mx-auto h-10 w-10 text-primary" />
            <h1 className="mt-4 text-xl font-semibold">Request access</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your account (<Slot node={emailSlot} />) doesn&apos;t have a
              seminary profile yet. Request access and an administrator will
              review it.
            </p>
            <Slot node={requestFormSlot} />
          </>
        )}

        {showAwaiting && (
          <>
            <Hourglass className="mx-auto h-10 w-10 text-primary" />
            <h1 className="mt-4 text-xl font-semibold">Awaiting approval</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Thanks, <Slot node={nameSlot} />! Your enrollment request is in.
              An administrator will approve your account — check back soon. If
              you just signed up, you may also need to confirm your email
              address.
            </p>
            <p className="mt-4 text-sm">
              <Link href="/apply" className="text-primary underline">
                Applying to the seminary? Continue your application →
              </Link>
            </p>
          </>
        )}

        {showRejected && (
          <>
            <ShieldX className="mx-auto h-10 w-10 text-destructive" />
            <h1 className="mt-4 text-xl font-semibold">Access not granted</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Your enrollment request wasn&apos;t approved. If you believe this
              is a mistake, contact the seminary office.
            </p>
          </>
        )}

        <div className="mt-8 flex justify-center gap-3">
          <Link href="/">
            <Button variant="outline">Home</Button>
          </Link>
          <Slot node={signOutSlot} />
        </div>
      </div>
    </div>
  );
}
