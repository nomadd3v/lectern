// Page for `/certificates`.
import Link from "next/link";
import { Award } from "lucide-react";
import { ManagedContent } from "@/components/managed-content";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireApproved } from "@/lib/auth";
import { certificatesCopy } from "@/lib/managed-content/pages/certificates";
import { completedCourses } from "@/lib/student-grades";
import { formatDate } from "@/lib/utils";

export const metadata = { title: "Certificates" };

export default async function CertificatesPage({
  searchParams,
}: {
  searchParams: Promise<{ mc?: string }>;
}): Promise<React.ReactElement> {
  const profile = await requireApproved();
  const { mc } = await searchParams;
  const completed = await completedCourses(profile.id);

  const listSlot =
    completed.length === 0 ? null : (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {completed.map((c) => (
          <Link key={c.enrollmentId} href={`/certificates/${c.enrollmentId}`}>
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Award className="h-5 w-5 text-primary" />
                  {c.courseTitle}
                </CardTitle>
                <CardDescription>
                  Completed {formatDate(c.completedAt)} · view certificate →
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    );

  return (
    <ManagedContent
      slug="certificates"
      path="/certificates"
      edit={mc === "edit"}
      subtree={certificatesCopy({
        showEmpty: completed.length === 0,
        listSlot,
      })}
    />
  );
}
