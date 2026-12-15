// Page for `/account`.
import { ManagedContent } from "@/components/managed-content";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthForm } from "@/components/auth-form";
import { updateFullName, updatePassword } from "@/lib/actions/auth";
import { requireApproved } from "@/lib/auth";
import { accountCopy } from "@/lib/managed-content/pages/account";

export const metadata = { title: "Account" };

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ password?: string; mc?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { password, mc } = await searchParams;

  const nameFormSlot = (
    <AuthForm action={updateFullName} submitLabel="Save name">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="fullName">Full name</Label>
        <Input
          id="fullName"
          name="fullName"
          defaultValue={profile.full_name}
          required
        />
      </div>
    </AuthForm>
  );

  const passwordFormSlot = (
    <AuthForm action={updatePassword} submitLabel="Change password">
      <input type="hidden" name="next" value="/account" />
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
  );

  return (
    <ManagedContent
      slug="account"
      path="/account"
      edit={mc === "edit"}
      subtree={accountCopy({
        identitySlot: (
          <>
            {profile.email} · <Badge variant="secondary">{profile.role}</Badge>
          </>
        ),
        showPasswordUpdated: password === "updated",
        nameFormSlot,
        passwordFormSlot,
      })}
    />
  );
}
