// Page for `/admin/enrollments`.
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { BookOpen } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Enrollments" };

export default async function AdminEnrollmentsPage(): Promise<React.ReactElement> {
  await requireAdmin();
  const supabase = await createClient();

  const { data: courses } = await supabase
    .from("courses")
    .select(
      "id, title, status, profiles!courses_instructor_id_fkey(full_name), enrollments(id, status, created_at, profiles!enrollments_student_id_fkey(full_name, email))"
    )
    .order("created_at");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Admin"
        title="Enrollments"
        lede="Cross-course view. Enroll or drop students from each course’s Manage → Roster page."
      />

      {(courses ?? []).length === 0 && (
        <Card>
          <CardContent className="p-0">
            <EmptyState
              icon={BookOpen}
              title="No courses yet"
              body="Enrollments show up here once a course exists."
              action={
                <Link href="/courses/new" className={buttonVariants()}>
                  New course
                </Link>
              }
            />
          </CardContent>
        </Card>
      )}

      {(courses ?? []).map((course) => {
        const active = course.enrollments.filter((e) => e.status === "active");
        const dropped = course.enrollments.filter(
          (e) => e.status === "dropped"
        );
        // Active first, dropped greyed underneath — dropped history was
        // previously invisible everywhere.
        const rows = [...active, ...dropped];
        return (
          <Card key={course.id}>
            <CardHeader>
              <CardTitle className="flex items-center gap-3">
                <Link
                  href={`/courses/${course.id}/manage/roster`}
                  className="hover:underline"
                >
                  {course.title}
                </Link>
                <Badge
                  variant={course.status === "published" ? "success" : "outline"}
                >
                  {course.status}
                </Badge>
              </CardTitle>
              <CardDescription>
                Instructor: {course.profiles?.full_name} · {active.length}{" "}
                active student{active.length === 1 ? "" : "s"}
                {dropped.length > 0 && ` · ${dropped.length} dropped`}
              </CardDescription>
            </CardHeader>
            {rows.length > 0 && (
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Student</TableHead>
                      <TableHead>Email</TableHead>
                      <TableHead>Enrolled</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((e) => (
                      <TableRow
                        key={e.id}
                        className={
                          e.status === "dropped" ? "opacity-60" : undefined
                        }
                      >
                        <TableCell className="font-medium">
                          {e.profiles?.full_name}
                        </TableCell>
                        <TableCell>{e.profiles?.email}</TableCell>
                        <TableCell>{formatDate(e.created_at)}</TableCell>
                        <TableCell>
                          {e.status === "dropped" ? (
                            <Badge variant="outline">dropped</Badge>
                          ) : (
                            <Badge variant="success">active</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            )}
          </Card>
        );
      })}
    </div>
  );
}
