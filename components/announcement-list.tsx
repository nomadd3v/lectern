// Component: announcement list.
import { ChevronDown, Megaphone, Trash2 } from "lucide-react";
import { ConfirmButton } from "@/components/confirm-button";
import { Markdown } from "@/components/markdown";
import { deleteAnnouncement } from "@/lib/actions/announcements";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

export type AnnouncementRow = {
  id: string;
  course_id: string | null;
  title: string;
  body_md: string;
  created_at: string;
  author?: { full_name: string | null } | null;
  course?: { title: string | null } | null;
};

/**
 * Announcement feed (ADR-010). Server component; when `canDelete` the row
 * carries the soft-delete form (author/instructor/admin — the RPC enforces).
 */
export function AnnouncementList({
  announcements,
  canDelete = false,
  emptyText = "No announcements yet.",
  compact = false,
}: {
  announcements: AnnouncementRow[];
  canDelete?: boolean;
  emptyText?: string;
  /** Title + meta only (dashboard / course sidebars). */
  compact?: boolean;
}): React.ReactElement {
  if (announcements.length === 0) {
    return <EmptyState icon={Megaphone} title={emptyText} className="py-6" />;
  }
  return (
    <ul className="flex flex-col divide-y divide-border">
      {announcements.map((a) => {
        const meta = (
          <p className="mt-1 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {(a.course_id === null || a.course?.title) && (
              <>
                <span className="font-medium text-foreground-soft">
                  {a.course_id === null ? "Seminary-wide" : a.course?.title}
                </span>
                <span aria-hidden>·</span>
              </>
            )}
            <span>{a.author?.full_name ?? "Staff"}</span>
            <span aria-hidden>·</span>
            <span>{formatDateTime(a.created_at)}</span>
          </p>
        );
        const body = a.body_md.trim() ? (
          <div className="mt-1.5 text-sm text-foreground-soft">
            <Markdown>{a.body_md}</Markdown>
          </div>
        ) : null;
        // Compact feeds (dashboard / course sidebar) show title + meta; tapping
        // expands the full announcement in place (native <details>, no JS).
        if (compact && body) {
          return (
            <li key={a.id} className="py-3.5 first:pt-1 last:pb-0">
              <details className="group">
                <summary className="focus-ring flex cursor-pointer list-none items-start gap-2 rounded-sm [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 text-[14.5px] font-bold leading-snug group-open:line-clamp-none">
                      {a.title}
                    </span>
                    {meta}
                  </span>
                  <ChevronDown
                    aria-hidden
                    className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                  />
                  <span className="sr-only">Show full announcement</span>
                </summary>
                {body}
              </details>
            </li>
          );
        }
        return (
        <li key={a.id} className="py-3.5 first:pt-1 last:pb-0">
          <div className="flex items-start gap-2">
            {/* Bold, and a size up from the body: the title has to win against
                the markdown underneath it, which can itself contain bold. */}
            <span
              className={
                compact
                  ? "line-clamp-2 min-w-0 flex-1 text-[14.5px] font-bold leading-snug"
                  : "min-w-0 flex-1 font-display text-[15.5px] font-bold leading-snug"
              }
            >
              {a.title}
            </span>
            {canDelete && (
              <form action={deleteAnnouncement}>
                <input type="hidden" name="announcementId" value={a.id} />
                {a.course_id && (
                  <input type="hidden" name="courseId" value={a.course_id} />
                )}
                <ConfirmButton
                  size="icon"
                  variant="ghost"
                  message={`Remove “${a.title}”?`}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </ConfirmButton>
              </form>
            )}
          </div>
          {meta}
          {!compact && body}
        </li>
        );
      })}
    </ul>
  );
}
