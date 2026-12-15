// Page for `/transcripts/[studentId]`.
import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { requireStaff } from "@/lib/auth";
import { completedCourses } from "@/lib/student-grades";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Student transcript" };

export default async function StudentTranscriptPage({
  params,
}: {
  params: Promise<{ studentId: string }>;
}): Promise<React.ReactElement> {
  const { studentId } = await params;
  // Staff, not admin-only: instructors see just their own courses' rows —
  // enrollments RLS already scopes what completedCourses() returns.
  await requireStaff();
  const supabase = await createClient();
  const { data: student } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", studentId)
    .maybeSingle();
  if (!student) notFound();

  const completed = await completedCourses(studentId);
  const scale = await getGradeScale();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Transcript"
        title={student.full_name}
        lede={student.email}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            Completed courses ({completed.length})
          </CardTitle>
        </CardHeader>
        <CardContent>
          {completed.length === 0 ? (
            <EmptyState
              icon={FileText}
              title="No completed courses yet"
              body="A course appears here once its instructor marks it complete."
              className="py-6"
            />
          ) : (
            <Table caption="Completed courses" stackOnMobile>
              <TableHeader>
                <TableRow>
                  <TableHead>Course</TableHead>
                  <TableHead>Instructor</TableHead>
                  <TableHead>Completed</TableHead>
                  <TableHead numeric>Final grade</TableHead>
                  <TableHead>
                    <span className="sr-only">Certificate</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {completed.map((c) => (
                  <TableRow key={c.enrollmentId}>
                    <TableCell className="font-medium">{c.courseTitle}</TableCell>
                    <TableCell label="Instructor">{c.instructorName}</TableCell>
                    <TableCell label="Completed">{formatDate(c.completedAt)}</TableCell>
                    <TableCell label="Final grade" numeric>{fmtGrade(c.finalPct, scale)}</TableCell>
                    <TableCell className="text-right">
                      <Link
                        href={`/certificates/${c.enrollmentId}`}
                        className="text-sm text-primary underline"
                      >
                        Certificate
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
