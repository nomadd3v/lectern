// Page for `/courses/new`.
import { CourseTemplatePicker } from "@/components/course-template-picker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "New course" };

export default async function NewCoursePage(): Promise<React.ReactElement> {
  const profile = await requireStaff();
  const supabase = await createClient();
  // "Copy an existing course" only offers courses this instructor teaches
  // (admins see every course, matching their broader manage access).
  const { data: copyableCourses } =
    profile.role === "admin"
      ? await supabase.from("courses").select("id, title").order("title")
      : await supabase
          .from("courses")
          .select("id, title")
          .eq("instructor_id", profile.id)
          .order("title");

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <PageHeader
        kicker="Courses"
        title="Create a course"
        lede="Start from a blank course, a template, or a copy of one you already teach."
      />
      <Card>
        <CardHeader>
          <CardTitle>Course setup</CardTitle>
        </CardHeader>
        <CardContent>
          <CourseTemplatePicker copyableCourses={copyableCourses ?? []} />
        </CardContent>
      </Card>
    </div>
  );
}
