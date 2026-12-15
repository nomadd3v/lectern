// Page for `/admin/announcements`.
import { AnnouncementList } from "@/components/announcement-list";
import { AuthForm } from "@/components/auth-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { postAnnouncement } from "@/lib/actions/announcements";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Seminary announcements" };

export default async function AdminAnnouncementsPage(): Promise<React.ReactElement> {
  await requireStaff();
  const supabase = await createClient();

  const { data: announcements } = await supabase
    .from("announcements")
    .select("*, author:profiles(full_name)")
    .is("course_id", null)
    .order("created_at", { ascending: false });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Staff"
        title="Announcements"
        lede="Seminary-wide notices — every approved member sees them on their dashboard."
      />
      <Card>
        <CardHeader>
          <CardTitle>Post a seminary-wide announcement</CardTitle>
          <CardDescription>
            Every approved member sees it on their dashboard. Announcements
            are automatically styled when posted. They can&apos;t be edited —
            remove and repost to correct one.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AuthForm action={postAnnouncement} submitLabel="Post announcement">
            <Input name="title" placeholder="Title" required />
            <Textarea
              name="bodyMd"
              rows={4}
              placeholder="Type the details normally — formatting is automatic"
            />
          </AuthForm>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Posted</CardTitle>
        </CardHeader>
        <CardContent>
          <AnnouncementList
            announcements={announcements ?? []}
            canDelete
            emptyText="No seminary-wide announcements yet."
          />
        </CardContent>
      </Card>
    </div>
  );
}
