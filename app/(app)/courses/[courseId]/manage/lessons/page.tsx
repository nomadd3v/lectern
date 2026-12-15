// Page for `/courses/[courseId]/manage/lessons`.
import { Plus } from "lucide-react";
import { LessonOutline } from "@/components/lesson-outline";
import { GuideLink } from "@/components/guide-link";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { createDraftLesson } from "@/lib/actions/lessons";
import { requireCourseInstructor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Manage lessons" };

export default async function ManageLessonsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { data: lessons } = await supabase
    .from("lessons")
    .select("id, title, section_title, sort_order, published_at")
    .eq("course_id", courseId)
    .order("sort_order");

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <GuideLink slug="adding-lessons" />
        <form action={createDraftLesson}>
          <input type="hidden" name="courseId" value={courseId} />
          <Button type="submit">
            <Plus className="h-4 w-4" /> New lesson
          </Button>
        </form>
      </div>
      <Card>
        <CardContent className="p-4">
          <LessonOutline courseId={courseId} lessons={lessons ?? []} />
        </CardContent>
      </Card>
    </div>
  );
}
