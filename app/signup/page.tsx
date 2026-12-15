// Page for `/signup`.
import { AuthForm } from "@/components/auth-form";
import { ManagedContent } from "@/components/managed-content";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signUp } from "@/lib/actions/auth";
import { signupCopy } from "@/lib/managed-content/pages/auth";

export const metadata = { title: "Sign up" };

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string }>;
}): Promise<React.ReactElement> {
  const { mc } = await searchParams;

  const formSlot = (
    <AuthForm touch action={signUp} submitLabel="Create account">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fullName">Full name</Label>
        <Input id="fullName" name="fullName" autoComplete="name" required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </div>
    </AuthForm>
  );

  return (
    <ManagedContent
      slug="signup"
      path="/signup"
      edit={mc === "edit"}
      subtree={signupCopy({ formSlot })}
    />
  );
}
