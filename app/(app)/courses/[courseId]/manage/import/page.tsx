// Page for `/courses/[courseId]/manage/import`.
import { ImportWorkbench } from "@/components/ingest/import-workbench";
import { ExcerptLibrary } from "@/components/ingest/excerpt-library";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireCourseInstructor } from "@/lib/auth";
import { listExcerpts } from "@/lib/actions/excerpts";
import { PRESETS, resolvePreset } from "@/lib/curriculum/presets";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Import content" };

// Governs every server action invoked from this page (classify/preview/accept/
// polish lanes). Every call is bounded — one document or one design-pass chunk
// — but a design-pass chunk legitimately runs minutes of model time (live:
// ~133s for a 7.2k-char chunk, 2026-07-20), so this is the Vercel
// fluid-compute ceiling rather than a tight bound.
export const maxDuration = 300;

export default async function ManageImportPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  const { course } = await requireCourseInstructor(courseId);
  const supabase = await createClient();
  const { data: tenant } = await supabase
    .from("tenants")
    .select("default_curriculum_preset")
    .limit(1)
    .maybeSingle();
  const defaultPresetKey = resolvePreset(
    course.curriculum_preset,
    tenant?.default_curriculum_preset
  ).key;

  // Preload the excerpt library server-side (staff-only; RLS + gate). The
  // client library component then owns add/edit/delete locally.
  const excerpts = await listExcerpts(courseId);

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Import content</CardTitle>
          <CardDescription>
            Bring in files (Word, PDF, or text) and web pages, and we&apos;ll
            sort them into lessons, a syllabus outline, quizzes, or readings. You
            review and approve every item before anything is added to your
            course — nothing lands automatically.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ImportWorkbench
            courseId={courseId}
            presets={PRESETS.map((p) => ({ key: p.key, label: p.label, summary: p.summary }))}
            defaultPresetKey={defaultPresetKey}
          />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <ExcerptLibrary courseId={courseId} initialExcerpts={excerpts} />
        </CardContent>
      </Card>
    </div>
  );
}
