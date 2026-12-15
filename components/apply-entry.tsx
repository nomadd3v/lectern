// Component: apply entry.
"use client";

import { AuthForm } from "@/components/auth-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startApplication } from "@/lib/actions/applications";

/**
 * Public entry point for a prospective student: collect an email and send a
 * magic link (startApplication). Reuses AuthForm — same useActionState +
 * FormState shell as login/signup.
 */
export function ApplyEntry({
  defaultEmail,
  submitLabel = "Send me the link",
}: {
  defaultEmail?: string;
  submitLabel?: string;
} = {}): React.ReactElement {
  return (
    <AuthForm touch action={startApplication} submitLabel={submitLabel}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email" required>
          Email
        </Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          defaultValue={defaultEmail}
          required
        />
      </div>
    </AuthForm>
  );
}
