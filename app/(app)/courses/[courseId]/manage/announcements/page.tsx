// Page for `/courses/[courseId]/manage/announcements`.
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
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Course announcements" };

export default async function ManageAnnouncementsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();

  const { data: announcements } = await supabase
    .from("announcements")
    .select("*, author:profiles(full_name)")
    .eq("course_id", courseId)
    .order("created_at", { ascending: false });

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Post an announcement</CardTitle>
          <CardDescription>
            Enrolled students see it on their dashboard and the course
            overview. Announcements are automatically styled when posted.
            They can&apos;t be edited — remove and repost to correct one.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AuthForm action={postAnnouncement} submitLabel="Post announcement">
            <input type="hidden" name="courseId" value={courseId} />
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
            emptyText="Nothing posted for this course yet."
          />
        </CardContent>
      </Card>
    </div>
  );
}
