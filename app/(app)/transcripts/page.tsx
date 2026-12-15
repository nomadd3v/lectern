// Page for `/transcripts`.
import { ManagedContent } from "@/components/managed-content";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { getGradeScale } from "@/lib/grade-scale";
import { fmtGrade } from "@/lib/grades";
import { requireApproved } from "@/lib/auth";
import { transcriptsCopy } from "@/lib/managed-content/pages/transcripts";
import { completedCourses } from "@/lib/student-grades";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Transcripts" };

export default async function TranscriptsPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { mc } = await searchParams;
  const completed = await completedCourses(profile.id);
  const scale = await getGradeScale();

  const tableSlot =
    completed.length === 0 ? null : (
      <Table caption="Completed courses" stackOnMobile>
        <TableHeader>
          <TableRow>
            <TableHead>Course</TableHead>
            <TableHead>Instructor</TableHead>
            <TableHead>Completed</TableHead>
            <TableHead numeric>Final grade</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {completed.map((c) => (
            <TableRow key={c.enrollmentId}>
              <TableCell className="font-medium">{c.courseTitle}</TableCell>
              <TableCell label="Instructor">{c.instructorName}</TableCell>
              <TableCell label="Completed">{formatDate(c.completedAt)}</TableCell>
              <TableCell label="Final grade" numeric>{fmtGrade(c.finalPct, scale)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );

  return (
    <ManagedContent
      slug="transcripts"
      path="/transcripts"
      edit={mc === "edit"}
      subtree={transcriptsCopy({
        nameSlot: profile.full_name,
        countSlot: `(${completed.length})`,
        showEmpty: completed.length === 0,
        tableSlot,
      })}
    />
  );
}
