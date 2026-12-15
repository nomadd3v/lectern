// Page for `/courses/[courseId]/discussions`.
import Link from "next/link";
import { MessagesSquare, Pin, Plus } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { requireApproved } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Discussions" };

export default async function DiscussionsPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireApproved();
  const supabase = await createClient();

  const { data: threads } = await supabase
    .from("discussion_threads")
    .select(
      "id, title, pinned, created_at, profiles:member_directory!discussion_threads_author_id_fkey(full_name), discussion_replies(id)"
    )
    .eq("course_id", courseId)
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-end">
        <Link href={`/courses/${courseId}/discussions/new`}>
          <Button>
            <Plus className="h-4 w-4" /> New discussion
          </Button>
        </Link>
      </div>
      <Card>
        <CardContent className="p-4">
          {(threads ?? []).length === 0 ? (
            <EmptyState
              icon={MessagesSquare}
              title="No discussions yet"
              body="Be the first to start a conversation with your class."
              action={
                <Link href={`/courses/${courseId}/discussions/new`} className={buttonVariants({ variant: "secondary" })}>
                  <Plus className="h-4 w-4" /> Start a discussion
                </Link>
              }
            />
          ) : (
            <ul className="flex flex-col divide-y divide-border">
              {(threads ?? []).map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/courses/${courseId}/discussions/${t.id}`}
                    className="flex items-center gap-3 px-2 py-3 hover:bg-muted"
                  >
                    {t.pinned && <Pin className="h-4 w-4 shrink-0 text-primary" />}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{t.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {t.profiles?.full_name} · {formatDateTime(t.created_at)}
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {t.discussion_replies.length}{" "}
                      {t.discussion_replies.length === 1 ? "reply" : "replies"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
