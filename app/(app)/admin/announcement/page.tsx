// Page for `/admin/announcement`.
import { PageHeader } from "@/components/page-header";
import { AnnouncementSendForm } from "@/components/announcement-send-form";
import { requireAdmin } from "@/lib/auth";

export const metadata = { title: "Restructure announcement" };

// Governs the server action invoked from this page: a send paces 600 ms per recipient.
export const maxDuration = 300;

export default async function AdminAnnouncementPage(): Promise<React.ReactElement> {
  await requireAdmin();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        kicker="Admin"
        title="Restructure announcement"
        lede="One-time email about the restructured seminary. Leave the confirmation blank for a dry run that lists who would get it. Only send after the new prices are live."
      />
      <AnnouncementSendForm />
    </div>
  );
}
