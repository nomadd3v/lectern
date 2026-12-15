// Page for `/reset-password`.
import { redirect } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { AuthForm } from "@/components/auth-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updatePassword } from "@/lib/actions/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Set a new password" };

// Standalone (outside the approved-only app shell) so users arriving from a
// recovery email — including still-pending accounts — can set a password.
export default async function ResetPasswordPage(): Promise<React.ReactElement> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  return (
    <div className="glass flex min-h-screen items-center justify-center px-4">
      <GlassBackdrop />
      <div className="glass-card w-full max-w-sm p-8">
        <div className="mb-2 flex items-center justify-center gap-2 font-display text-lg font-bold">
          <BrandMark plate className="h-9 w-9" />
          Example Seminary
        </div>
        <p className="mb-6 text-center text-sm text-muted-foreground">
          Choose a new password for {user.email}.
        </p>
        <AuthForm touch action={updatePassword} submitLabel="Set new password">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="confirm">Confirm new password</Label>
            <Input
              id="confirm"
              name="confirm"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
        </AuthForm>
      </div>
    </div>
  );
}
