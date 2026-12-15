// Default editable copy for the account page (overridable by staff via managed content).
import type { ReactNode } from "react";
import { Slot } from "@/lib/managed-content/slot";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PageHeader,
  PageHeaderKicker,
  PageHeaderLede,
  PageHeaderTitle,
} from "@/components/page-header";

/**
 * Static, managed copy for /account.
 *
 * Field labels are managed (they render as <Label> children, which the walker
 * descends). The submit-button captions are NOT: AuthForm takes `submitLabel`
 * as a prop, and props are never walked — only children. Changing those stays
 * a code change.
 */
export function accountCopy(opts?: {
  identitySlot?: ReactNode;
  showPasswordUpdated?: boolean;
  nameFormSlot?: ReactNode;
  passwordFormSlot?: ReactNode;
}): ReactNode {
  const {
    identitySlot,
    showPasswordUpdated = true,
    nameFormSlot,
    passwordFormSlot,
  } = opts ?? {};

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <PageHeader>
        <PageHeaderKicker>Settings</PageHeaderKicker>
        <PageHeaderTitle>Account</PageHeaderTitle>
        <PageHeaderLede>
          <Slot node={identitySlot} />
        </PageHeaderLede>
      </PageHeader>

      {showPasswordUpdated && (
        <Card className="border-success/40">
          <CardContent className="p-4 text-sm text-success">
            Password updated.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Display name</CardTitle>
        </CardHeader>
        <CardContent>
          <Slot node={nameFormSlot} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Change password</CardTitle>
          <CardDescription>At least 8 characters.</CardDescription>
        </CardHeader>
        <CardContent>
          <Slot node={passwordFormSlot} />
        </CardContent>
      </Card>
    </div>
  );
}
