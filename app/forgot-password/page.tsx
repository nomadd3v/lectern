// Page for `/forgot-password`.
import Link from "next/link";
import { MailCheck } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { AuthForm } from "@/components/auth-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { requestPasswordReset } from "@/lib/actions/auth";

export const metadata = { title: "Forgot password" };

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ sent?: string }>;
}): Promise<React.ReactElement> {
  const { sent } = await searchParams;

  return (
    <div className="glass flex min-h-screen items-center justify-center px-4">
      <GlassBackdrop />
      <div className="glass-card w-full max-w-sm p-8">
        <Link
          href="/"
          className="mb-6 flex items-center justify-center gap-2 font-display text-lg font-bold"
        >
          <BrandMark plate className="h-9 w-9" />
          Example Seminary
        </Link>

        {sent ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <MailCheck className="h-10 w-10 text-primary" />
            <h1 className="text-lg font-semibold">Check your email</h1>
            <p className="text-sm text-muted-foreground">
              If an account exists for that address, a password reset link is
              on its way. The link signs you in and asks for a new password.
            </p>
          </div>
        ) : (
          <>
            <p className="mb-6 text-center text-sm text-muted-foreground">
              Enter your email and we&apos;ll send you a link to reset your
              password.
            </p>
            <AuthForm touch action={requestPasswordReset} submitLabel="Send reset link">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="email">Email</Label>
                <Input id="email" name="email" type="email" autoComplete="email" required />
              </div>
            </AuthForm>
          </>
        )}

        <p className="mt-4 text-center text-sm text-muted-foreground">
          <Link href="/login" className="text-primary underline">
            Back to sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
