// Page for `/login`.
import { AuthForm } from "@/components/auth-form";
import { ManagedContent } from "@/components/managed-content";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signIn } from "@/lib/actions/auth";
import { loginCopy } from "@/lib/managed-content/pages/auth";
import Link from "next/link";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; mc?: string }>;
}): Promise<React.ReactElement> {
  const { next, mc } = await searchParams;

  const formSlot = (
    <AuthForm touch action={signIn} submitLabel="Sign in">
      {next && <input type="hidden" name="next" value={next} />}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          required
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <Label htmlFor="password">Password</Label>
          <Link
            href="/forgot-password"
            className="focus-ring rounded-sm text-xs font-semibold text-primary-ink underline decoration-primary-ink/30 underline-offset-4 hover:decoration-primary-ink"
          >
            Forgot?
          </Link>
        </div>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
    </AuthForm>
  );

  return (
    <ManagedContent
      slug="login"
      path="/login"
      edit={mc === "edit"}
      subtree={loginCopy({ formSlot })}
    />
  );
}
