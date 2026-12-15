// Page for `/admin/grade-scale`.
import { GradeScaleGrid } from "@/components/grade-scale-grid";
import { requireStaff } from "@/lib/auth";
import { listGradeScaleBands } from "@/lib/grade-scale";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Grading scale" };

export default async function GradeScalePage(): Promise<React.ReactElement> {
  await requireStaff();
  const bands = await listGradeScaleBands();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Staff"
        title="Grading scale"
        lede="One table for the whole seminary — gradebooks, student grade pages, transcripts, and certificates all read from it. Click a cell to edit, just like a spreadsheet, then Save. Cutoffs are inclusive (with A- at 90, a 90% is an A-), and keeping a 0% band means every grade lands somewhere."
      />
      <GradeScaleGrid bands={bands} />
    </div>
  );
}
