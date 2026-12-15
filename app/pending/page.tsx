// Page for `/pending`.
import { redirect } from "next/navigation";
import { ManagedContent } from "@/components/managed-content";
import { Button } from "@/components/ui/button";
import { requestAccess, signOut } from "@/lib/actions/auth";
import { getProfile } from "@/lib/auth";
import { pendingCopy } from "@/lib/managed-content/pages/pending";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Awaiting approval" };

export default async function PendingPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string }>;
}): Promise<React.ReactElement> {
  const { mc } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const profile = await getProfile();
  // An approved admin normally can't see this page at all, so edit mode is the
  // one way to reach its copy — skip the bounce when they ask for it.
  if (profile?.status === "approved" && mc !== "edit") redirect("/dashboard");

  // In edit mode every state is shown at once so all three can be proof-read
  // and reworded in one pass — the same preview-as-visitor trick /apply uses.
  const editMode = mc === "edit";

  return (
    <ManagedContent
      slug="pending"
      path="/pending"
      edit={editMode}
      subtree={pendingCopy({
        showRequestAccess: editMode || !profile,
        emailSlot: user.email,
        requestFormSlot: (
          <form action={requestAccess} className="mt-6">
            <Button type="submit" className="w-full">
              Request access
            </Button>
          </form>
        ),
        showAwaiting: editMode || profile?.status === "pending",
        nameSlot: profile?.full_name,
        showRejected: editMode || profile?.status === "rejected",
        signOutSlot: (
          <form action={signOut}>
            <Button variant="ghost" type="submit">
              Sign out
            </Button>
          </form>
        ),
      })}
    />
  );
}
