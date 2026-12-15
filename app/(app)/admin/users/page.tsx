// Page for `/admin/users`.
import Link from "next/link";
import { GuideLink } from "@/components/guide-link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/confirm-button";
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
import { archiveUser, restoreUser, setUserRole, setUserStatus } from "@/lib/actions/admin";
import { isArchivedView, splitUsers } from "@/lib/users-view";
import { requireStaff, type Profile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { UserCheck } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";

export const metadata = { title: "Users" };

function statusBadge(status: Profile["status"]): React.ReactElement {
  if (status === "approved") return <Badge variant="success">Approved</Badge>;
  if (status === "pending") return <Badge variant="warning">Pending</Badge>;
  return <Badge variant="destructive">Rejected</Badge>;
}

/** Avatar + name over email — one column instead of two. */
function PersonCell({ user }: { user: Profile }): React.ReactElement {
  return (
    <div className="flex min-w-0 max-w-[15rem] items-center gap-3">
      <Avatar name={user.full_name} className="max-sm:hidden" />
      <div className="min-w-0">
        <div className="truncate font-semibold">{user.full_name}</div>
        <div className="truncate text-xs font-normal text-muted-foreground">
          {user.email}
        </div>
      </div>
    </div>
  );
}

function RoleSelect({
  user,
  disabled,
}: {
  user: Profile;
  disabled: boolean;
}): React.ReactElement {
  return (
    <form action={setUserRole} className="inline-flex items-center gap-2">
      <input type="hidden" name="userId" value={user.id} />
      <select
        name="role"
        defaultValue={user.role}
        disabled={disabled}
        className="h-9 rounded-lg border border-input bg-card px-2.5 text-[13.5px] font-medium disabled:opacity-50"
      >
        <option value="student">student</option>
        <option value="instructor">instructor</option>
        <option value="admin">admin</option>
      </select>
      <Button size="sm" variant="outline" type="submit" disabled={disabled}>
        Set
      </Button>
    </form>
  );
}

/**
 * Whether this pending member has an admissions application on file. Signing up
 * at /signup mints a profile directly, so a member can be sitting in the queue
 * having never applied — that is a real state, not a bug, and admissions needs
 * to see it before approving rather than assume a form was filled in.
 */
function ApplicationCell({
  app,
}: {
  app?: { id: string; status: string };
}): React.ReactElement {
  if (!app) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        <Badge variant="warning">No application</Badge>
        <span className="text-xs text-muted-foreground">signed up directly</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <Badge variant="info">Applied</Badge>
      <Link
        href={`/admin/applications/${app.id}`}
        className="text-[13px] font-semibold text-primary-ink underline underline-offset-4"
      >
        {app.status === "submitted" ? "Review" : `View (${app.status})`}
      </Link>
    </div>
  );
}

/** Archive control (admin only, never on your own row). Soft: the person is hidden and loses access, nothing is deleted. */
function ArchiveForm({ user }: { user: Profile }): React.ReactElement {
  return (
    <form action={archiveUser}>
      <input type="hidden" name="userId" value={user.id} />
      <ConfirmButton
        size="sm"
        variant="ghost"
        message={`Archive ${user.full_name}? They will be hidden from this list and lose access. Their enrollments, payments and grades are kept, and you can restore them from Archived.`}
        confirmLabel="Archive"
      >
        Archive
      </ConfirmButton>
    </form>
  );
}

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}): Promise<React.ReactElement> {
  // Staff since 028: instructors work the STUDENT roster (approve/reject/
  // revoke); role management and staff rows stay admin-only. RLS enforces the
  // same split — the page filter is UX, not security.
  const viewer = await requireStaff();
  const showArchived = isArchivedView((await searchParams).view);
  const isAdmin = viewer.role === "admin";
  const supabase = await createClient();
  const { data: all } = await supabase
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false });

  // Which pending members actually came through /apply. Admissions applications
  // are admin-only under 017's RLS (instructors get zero rows), so an instructor
  // would see a false "no application" on every row — hence admins only, and the
  // column is hidden entirely for instructors rather than shown empty.
  const { data: apps } = isAdmin
    ? await supabase
        .from("applications")
        .select("id, user_id, status")
        .is("deleted_at", null)
    : { data: null };
  const applicationByUser = new Map(
    (apps ?? []).map((a) => [a.user_id, a] as const)
  );

  const { pending, rest, archived } = splitUsers(all ?? [], isAdmin);

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        kicker={isAdmin ? "Admin" : "Staff"}
        title={isAdmin ? "Users" : "Students"}
        lede={
          isAdmin
            ? "Approve enrollment requests and manage roles."
            : "Approve enrollment requests and manage student access."
        }
        actions={
          <GuideLink slug="roster-and-accounts" label="Revoke vs. drop: how does this work?" />
        }
      />

      {isAdmin && (
        <nav aria-label="Users view" className="flex gap-2 text-sm font-semibold">
          <Link
            href="/admin/users"
            aria-current={showArchived ? undefined : "page"}
            className={showArchived ? "text-primary-ink underline underline-offset-4" : "text-foreground"}
          >
            Active
          </Link>
          <Link
            href="/admin/users?view=archived"
            aria-current={showArchived ? "page" : undefined}
            className={showArchived ? "text-foreground" : "text-primary-ink underline underline-offset-4"}
          >
            Archived ({archived.length})
          </Link>
        </nav>
      )}

      {isAdmin && showArchived ? (
        <Card>
          <CardHeader>
            <CardTitle>
              Archived{" "}
              <span className="font-sans text-sm font-normal text-muted-foreground">
                · {archived.length}
              </span>
            </CardTitle>
            <CardDescription>
              Hidden from the member lists and without access. Nothing is deleted.
              Restoring brings the person back as Rejected; approve them again if
              they should have access.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {archived.length === 0 ? (
              <EmptyState
                icon={UserCheck}
                title="Nobody is archived"
                body="Archived users will be listed here."
                className="py-6"
              />
            ) : (
              <Table caption="Archived users" stackOnMobile>
                <TableHeader>
                  <TableRow>
                    <TableHead>Person</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Archived</TableHead>
                    <TableHead>
                      <span className="sr-only">Restore</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {archived.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell>
                        <PersonCell user={u} />
                      </TableCell>
                      <TableCell label="Role">{u.role}</TableCell>
                      <TableCell label="Archived" className="whitespace-nowrap">
                        {formatDate(u.archived_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <form action={restoreUser}>
                          <input type="hidden" name="userId" value={u.id} />
                          <Button size="sm" variant="outline" type="submit">
                            Restore
                          </Button>
                        </form>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      ) : (
        <>
      <Card className={pending.length > 0 ? "border-warning-ink/25" : undefined}>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Pending approval
            <Badge variant={pending.length > 0 ? "warning" : "neutral"} dot={false}>
              {pending.length}
            </Badge>
          </CardTitle>
          <CardDescription>
            New signups land here until you approve them. Applicants who came
            through admissions link to their application.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <EmptyState
              icon={UserCheck}
              title="No pending requests"
              body="New signups will appear here for approval."
              className="py-6"
            />
          ) : (
            <Table caption="Members waiting for approval" stackOnMobile>
              <TableHeader>
                <TableRow>
                  <TableHead>Person</TableHead>
                  <TableHead>Requested</TableHead>
                  {isAdmin && <TableHead>Application</TableHead>}
                  <TableHead className="text-right">Decision</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pending.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <PersonCell user={u} />
                    </TableCell>
                    <TableCell label="Requested" className="whitespace-nowrap">
                      {formatDate(u.created_at)}
                    </TableCell>
                    {isAdmin && (
                      <TableCell label="Application">
                        <ApplicationCell app={applicationByUser.get(u.id)} />
                      </TableCell>
                    )}
                    <TableCell>
                      <div className="flex justify-end gap-2 max-sm:justify-start max-sm:pt-1">
                        <form action={setUserStatus}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="status" value="rejected" />
                          <ConfirmButton
                            size="sm"
                            variant="outline"
                            message={`Reject ${u.full_name}’s request?`}
                            description="They won’t get access to the seminary. You can still approve them later from the members list."
                            confirmLabel="Reject"
                          >
                            Reject
                          </ConfirmButton>
                        </form>
                        {isAdmin && u.id !== viewer.id && <ArchiveForm user={u} />}
                        <form action={setUserStatus}>
                          <input type="hidden" name="userId" value={u.id} />
                          <input type="hidden" name="status" value="approved" />
                          <Button size="sm" type="submit">
                            Approve
                          </Button>
                        </form>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            All members{" "}
            <span className="font-sans text-sm font-normal text-muted-foreground">
              · {rest.length}
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table caption="All members" stackOnMobile>
            <TableHeader>
              <TableRow>
                <TableHead>Person</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Access</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Joined</TableHead>
                <TableHead>
                  <span className="sr-only">Transcript</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rest.map((u) => (
                <TableRow key={u.id}>
                  <TableCell>
                    <PersonCell user={u} />
                  </TableCell>
                  <TableCell label="Status">{statusBadge(u.status)}</TableCell>
                  <TableCell label="Access">
                    <div className="flex items-center gap-2">
                      {u.id !== viewer.id &&
                        (u.status === "approved" ? (
                          <form action={setUserStatus}>
                            <input type="hidden" name="userId" value={u.id} />
                            <input
                              type="hidden"
                              name="status"
                              value="rejected"
                            />
                            <ConfirmButton
                              size="sm"
                              variant="ghost"
                              className="text-destructive"
                              message={`Revoke access for ${u.full_name}? They will be signed out of the app content until re-approved.`}
                            >
                              Revoke
                            </ConfirmButton>
                          </form>
                        ) : (
                          <form action={setUserStatus}>
                            <input type="hidden" name="userId" value={u.id} />
                            <input
                              type="hidden"
                              name="status"
                              value="approved"
                            />
                            <Button size="sm" variant="outline" type="submit">
                              Approve
                            </Button>
                          </form>
                        ))}
                      {isAdmin && u.id !== viewer.id && <ArchiveForm user={u} />}
                    </div>
                  </TableCell>
                  <TableCell label="Role">
                    {isAdmin ? (
                      <RoleSelect user={u} disabled={u.id === viewer.id} />
                    ) : (
                      u.role
                    )}
                  </TableCell>
                  <TableCell label="Joined" className="whitespace-nowrap">
                    {formatDate(u.created_at)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Link
                      href={`/transcripts/${u.id}`}
                      className="text-[13px] font-semibold text-primary-ink underline underline-offset-4"
                    >
                      Transcript
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
        </>
      )}
    </div>
  );
}
