// Page for `/certificates/[enrollmentId]`.
import { notFound } from "next/navigation";
import { BrandMark } from "@/components/brand-mark";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { PrintButton } from "@/components/print-button";
import { requireApproved } from "@/lib/auth";
import { getGradeScale } from "@/lib/grade-scale";
import { CERT_NAME_CLASS, certNameSize } from "@/lib/certificate";
import { courseGrade, fmtGrade } from "@/lib/grades";
import { studentCourseGrades } from "@/lib/student-grades";
import { createClient } from "@/lib/supabase/server";
import { cn, formatDate } from "@/lib/utils";

export const metadata = { title: "Certificate" };

export default async function CertificatePage({
  params,
}: {
  params: Promise<{ enrollmentId: string }>;
}): Promise<React.ReactElement> {
  const { enrollmentId } = await params;
  const profile = await requireApproved();
  const supabase = await createClient();

  const { data: enrollment } = await supabase
    .from("enrollments")
    .select(
      "id, student_id, course_id, completed_at, courses(title, instructor_id, profiles:member_directory!courses_instructor_id_fkey(full_name)), profiles!enrollments_student_id_fkey(full_name)"
    )
    .eq("id", enrollmentId)
    .maybeSingle();

  const isOwn = enrollment?.student_id === profile.id;
  // Own, admin, or the course's instructor (they issued the completion).
  const isCourseInstructor =
    profile.role === "instructor" &&
    enrollment?.courses?.instructor_id === profile.id;
  if (
    !enrollment?.completed_at ||
    !enrollment.courses ||
    (!isOwn && profile.role !== "admin" && !isCourseInstructor)
  ) {
    notFound();
  }

  // Same courseGrade() every other surface uses — a certificate can never
  // print a number the gradebook disagrees with (ADR-017).
  const { items, categories } = await studentCourseGrades(
    enrollment.course_id,
    enrollment.student_id
  );
  const scale = await getGradeScale();
  const finalGrade = courseGrade(items, categories);

  const studentName = enrollment.profiles?.full_name ?? "";

  // Print contract lives in globals.css (`.certificate`, `@page certificate`):
  // US Letter landscape, one unbroken page, colours kept, shell hidden.
  return (
    <div className="certificate-page flex flex-col items-center gap-6">
      <div className="flex w-full max-w-4xl flex-wrap items-center justify-between gap-3 print:hidden">
        <Breadcrumb
          items={[
            { label: "Certificates", href: "/certificates" },
            { label: enrollment.courses.title },
          ]}
        />
        <PrintButton />
      </div>

      <article
        aria-label="Certificate of completion"
        className="certificate relative flex w-full max-w-4xl flex-col items-center rounded-md border border-[#d9cfe3] bg-[#fffdf8] px-6 py-12 text-center shadow-[var(--shadow-card)] sm:px-16 sm:py-14"
      >
        <div className="flex items-center justify-center gap-2.5 font-display text-xl font-black text-primary-ink">
          <BrandMark plate className="h-10 w-10" />
          Example Seminary
        </div>
        <p className="mt-2 text-[10.5px] font-bold uppercase tracking-[0.18em] text-muted-foreground">
          Example Church · Anytown, State
        </p>
        <p className="mt-6 text-xs font-bold uppercase tracking-[0.32em] text-primary-ink">
          Certificate of Completion
        </p>
        <p className="mt-6 text-[13.5px] text-muted-foreground">
          This certifies that
        </p>
        <p
          className={cn(
            "mt-2 max-w-full font-display font-black leading-[1.1] tracking-[-0.012em] [overflow-wrap:anywhere] [text-wrap:balance]",
            CERT_NAME_CLASS[certNameSize(studentName)]
          )}
        >
          {studentName}
        </p>
        <p className="mt-6 text-[13.5px] text-muted-foreground">
          has successfully completed the course
        </p>
        <p className="mt-2 max-w-full font-display text-[clamp(20px,5vw,26px)] font-bold leading-tight [overflow-wrap:anywhere] [text-wrap:balance]">
          {enrollment.courses.title}
        </p>
        <p className="mt-8 text-[13.5px] text-muted-foreground">
          Completed {formatDate(enrollment.completed_at)}
        </p>
        {finalGrade != null && (
          <p className="mt-1 text-[13.5px] text-muted-foreground">
            Final grade {fmtGrade(finalGrade, scale)}
          </p>
        )}
        <div className="mt-10 flex w-full flex-wrap items-end justify-between gap-6 text-sm">
          <div className="min-w-48 text-left">
            <p className="border-t border-foreground/40 pt-1 font-medium">
              {enrollment.courses.profiles?.full_name ?? "—"}
            </p>
            <p className="text-xs text-muted-foreground">Instructor</p>
          </div>
          <p className="max-w-full text-left text-[11px] text-muted-foreground [overflow-wrap:anywhere] sm:text-right">
            Certificate ID
            <span className="block font-mono">{enrollment.id}</span>
          </p>
        </div>
      </article>
      <p className="max-w-4xl text-center text-xs text-muted-foreground print:hidden">
        Print it, or choose &ldquo;Save as PDF&rdquo; in the print dialog. Set
        the layout to Landscape if your browser asks.
      </p>
    </div>
  );
}
