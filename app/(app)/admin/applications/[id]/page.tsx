// Page for `/admin/applications/[id]`.
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmButton } from "@/components/confirm-button";
import { RequestDocuments } from "@/components/request-documents";
import {
  APPLICATION_AGREEMENTS,
  APPLICATION_SECTIONS,
  EDUCATION_LEVEL_LABELS,
  LEGACY_REGISTRATION_FEE,
  TUITION_TERMS,
  missingRequiredDocuments,
  formatAnswer,
  legacyEmergencyAnswers,
  legacyReferenceAnswers,
} from "@/lib/applications-fields";
import {
  deleteApplication,
  sendPaymentLinkEmail,
  setApplicationStatus,
} from "@/lib/actions/applications";
import { requireStaff } from "@/lib/auth";
import { STORAGE_BUCKET } from "@/lib/storage-paths";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/types";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";

export const metadata = { title: "Review application" };

type Application = Database["lectern"]["Tables"]["applications"]["Row"];

function statusBadge(status: Application["status"]): React.ReactElement {
  if (status === "submitted") return <Badge variant="warning">submitted</Badge>;
  if (status === "accepted") return <Badge variant="success">accepted</Badge>;
  if (status === "rejected")
    return <Badge variant="destructive">rejected</Badge>;
  return <Badge variant="outline">{status}</Badge>;
}

export default async function AdminApplicationReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.ReactElement> {
  const { id } = await params;
  await requireStaff();
  const supabase = await createClient();
  const { data: application } = await supabase
    .from("applications")
    .select("*")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!application) notFound();

  const answers = (application.answers ?? {}) as Record<string, unknown>;
  const agreements =
    typeof answers.agreements === "object" && answers.agreements !== null
      ? (answers.agreements as Record<string, unknown>)
      : {};
  const signature =
    typeof answers.signature === "object" && answers.signature !== null
      ? (answers.signature as Record<string, unknown>)
      : {};
  const signatureName =
    typeof signature.name === "string" && signature.name.trim() !== ""
      ? signature.name
      : "Not provided";
  const diplomaPath =
    typeof answers.diplomaPath === "string" ? answers.diplomaPath : null;
  const legacyRefs = [...legacyReferenceAnswers(answers), ...legacyEmergencyAnswers(answers)];
  const paymentLinkSentAt =
    typeof answers.paymentLinkSentAt === "string"
      ? answers.paymentLinkSentAt
      : null;
  const transcriptPath =
    typeof answers.transcriptPath === "string" ? answers.transcriptPath : null;

  let diplomaUrl: string | null = null;
  if (diplomaPath) {
    const { data: signed } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(diplomaPath, 3600);
    diplomaUrl = signed?.signedUrl ?? null;
  }
  let transcriptUrl: string | null = null;
  if (transcriptPath) {
    const { data: signed } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(transcriptPath, 3600);
    transcriptUrl = signed?.signedUrl ?? null;
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        breadcrumb={
          <Link
            href="/admin/applications"
            className="focus-ring rounded-sm text-primary-ink underline"
          >
            &larr; Applications
          </Link>
        }
        kicker="Application"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {application.full_name}
            {statusBadge(application.status)}
          </span>
        }
        lede={application.email}
      >
        <p className="text-sm text-muted-foreground">
          Submitted {formatDate(application.submitted_at)}
        </p>
      </PageHeader>

      <RequestDocuments
        applicationId={application.id}
        missing={missingRequiredDocuments(answers).map((doc) => doc.label)}
      />

      <Card>
        <CardHeader>
          <CardTitle>Education</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div>
            <div className="text-sm font-medium">Highest education level</div>
            <div className="text-sm text-muted-foreground">
              {(application.education_level &&
                EDUCATION_LEVEL_LABELS[application.education_level]) ??
                "Not provided"}
            </div>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:gap-6">
            {diplomaUrl ? (
              <div>
                <div className="text-sm font-medium">Diploma / GED (optional, uploaded earlier)</div>
                <a
                  href={diplomaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-sm text-primary underline"
                >
                  View diploma/GED
                </a>
              </div>
            ) : null}
            {transcriptPath && (
              <div>
                <div className="text-sm font-medium">Transcript</div>
                {transcriptUrl ? (
                  <a
                    href={transcriptUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm text-primary underline"
                  >
                    View transcript
                  </a>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    Not available
                  </div>
                )}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {APPLICATION_SECTIONS.map((section) => (
        <Card key={section.id}>
          <CardHeader>
            <CardTitle>{section.title}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {section.fields.map((field) => (
              <div key={field.key}>
                <div className="text-sm font-medium">{field.label}</div>
                <div className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {formatAnswer(field, answers[field.key])}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      {legacyRefs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Removed questions (older application)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {legacyRefs.map(({ field, value }) => (
              <div key={field.key}>
                <div className="text-sm font-medium">{field.label}</div>
                <div className="whitespace-pre-wrap text-sm text-muted-foreground">
                  {value}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Agreements</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-2 text-sm">
            {APPLICATION_AGREEMENTS.map((agreement) => (
              <li key={agreement.key} className="flex gap-2">
                <span>{agreements[agreement.key] === true ? "✓" : "—"}</span>
                <span className="text-muted-foreground">{agreement.label}</span>
              </li>
            ))}
            <li key={TUITION_TERMS.key} className="flex gap-2">
              <span>{agreements[TUITION_TERMS.key] === true ? "✓" : "—"}</span>
              <span className="text-muted-foreground">{TUITION_TERMS.label}</span>
            </li>
            {agreements[LEGACY_REGISTRATION_FEE.key] === true ? (
              <li key={LEGACY_REGISTRATION_FEE.key} className="flex gap-2">
                <span>✓</span>
                <span className="text-muted-foreground">
                  {LEGACY_REGISTRATION_FEE.label}
                </span>
              </li>
            ) : null}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signature</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm">
            <span className="font-medium">{signatureName}</span>
            <span className="text-muted-foreground">
              {" "}
              &mdash; submitted {formatDate(application.submitted_at)}
            </span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Decision</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {application.status === "submitted" ? (
            <div className="flex flex-wrap gap-2">
              <form action={setApplicationStatus}>
                <input type="hidden" name="applicationId" value={application.id} />
                <input type="hidden" name="decision" value="accepted" />
                <Button type="submit">Accept</Button>
              </form>
              <form action={setApplicationStatus}>
                <input type="hidden" name="applicationId" value={application.id} />
                <input type="hidden" name="decision" value="rejected" />
                <ConfirmButton
                  message={`Reject ${application.full_name}'s application? They will not be approved as a student.`}
                >
                  Reject
                </ConfirmButton>
              </form>
            </div>
          ) : (
            <p className="text-sm">
              <span className="font-medium">
                {application.status === "accepted" ? "Accepted" : "Rejected"}
              </span>{" "}
              <span className="text-muted-foreground">
                on {formatDate(application.decided_at)}
              </span>
            </p>
          )}

          {application.status === "accepted" && (
            <div className="flex flex-wrap items-center gap-3">
              <form action={sendPaymentLinkEmail}>
                <input
                  type="hidden"
                  name="applicationId"
                  value={application.id}
                />
                <Button type="submit" variant="outline">
                  {paymentLinkSentAt
                    ? "Re-send payment link"
                    : "Send payment link"}
                </Button>
              </form>
              <span className="text-sm text-muted-foreground">
                {paymentLinkSentAt
                  ? `Payment link sent ${formatDate(paymentLinkSentAt)}`
                  : "Emails the course payment link."}
              </span>
            </div>
          )}

          <form action={deleteApplication}>
            <input type="hidden" name="applicationId" value={application.id} />
            <ConfirmButton
              variant="ghost"
              className="text-destructive"
              message={`Archive ${application.full_name}'s application? It will be hidden from the applications list. This can only be undone from the console.`}
              confirmLabel="Archive"
            >
              Archive application
            </ConfirmButton>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
