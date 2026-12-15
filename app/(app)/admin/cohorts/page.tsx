// Page for `/admin/cohorts`.
import { Trash2, UsersRound } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createCohort, deleteCohort, updateCohort } from "@/lib/actions/cohorts";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";

export const metadata = { title: "Terms" };

export default async function CohortsPage(): Promise<React.ReactElement> {
  await requireStaff();
  const supabase = await createClient();
  const [{ data: cohorts }, { data: courses }] = await Promise.all([
    supabase
      .from("cohorts")
      .select("*")
      .order("sort_order")
      .order("starts_on", { ascending: false, nullsFirst: false }),
    supabase.from("courses").select("id, cohort_id"),
  ]);
  const courseCount = new Map<string, number>();
  for (const c of courses ?? []) {
    if (c.cohort_id) {
      courseCount.set(c.cohort_id, (courseCount.get(c.cohort_id) ?? 0) + 1);
    }
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        kicker="Staff"
        title="Terms"
        lede="Group courses into terms or cohorts. Instructors assign a course to a term in its Settings."
      />

      <Card>
        <CardHeader>
          <CardTitle>Terms ({(cohorts ?? []).length})</CardTitle>
          <CardDescription>
            Removing a term hides it everywhere; its courses simply lose the
            label. A database administrator can restore it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {(cohorts ?? []).length === 0 && (
            <EmptyState
              icon={UsersRound}
              title="No terms yet"
              body="Create the first one below."
              className="py-6"
            />
          )}
          {(cohorts ?? []).map((c) => (
            <details
              key={c.id}
              className="rounded-md border border-border px-4 py-3"
            >
              <summary className="flex cursor-pointer items-center gap-3 text-sm">
                <UsersRound className="h-4 w-4 text-primary" />
                <span className="font-medium">{c.name}</span>
                <span className="text-muted-foreground">
                  {c.starts_on ? formatDate(c.starts_on) : "—"}
                  {" → "}
                  {c.ends_on ? formatDate(c.ends_on) : "—"}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {courseCount.get(c.id) ?? 0} course
                  {(courseCount.get(c.id) ?? 0) === 1 ? "" : "s"} · edit
                </span>
              </summary>
              <div className="mt-4 flex flex-col gap-4">
                <AuthForm action={updateCohort} submitLabel="Save term">
                  <input type="hidden" name="cohortId" value={c.id} />
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`name-${c.id}`}>Name</Label>
                    <Input id={`name-${c.id}`} name="name" defaultValue={c.name} required />
                  </div>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`starts-${c.id}`}>Starts</Label>
                      <Input
                        id={`starts-${c.id}`}
                        name="startsOn"
                        type="date"
                        defaultValue={c.starts_on ?? ""}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`ends-${c.id}`}>Ends</Label>
                      <Input
                        id={`ends-${c.id}`}
                        name="endsOn"
                        type="date"
                        defaultValue={c.ends_on ?? ""}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`sort-${c.id}`}>Sort order</Label>
                      <Input
                        id={`sort-${c.id}`}
                        name="sortOrder"
                        type="number"
                        defaultValue={c.sort_order}
                      />
                    </div>
                  </div>
                </AuthForm>
                <form action={deleteCohort}>
                  <input type="hidden" name="cohortId" value={c.id} />
                  <ConfirmButton
                    size="sm"
                    message={`Remove term “${c.name}”? Its courses keep running and just lose the label.`}
                  >
                    <Trash2 className="h-4 w-4" /> Remove term
                  </ConfirmButton>
                </form>
              </div>
            </details>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>New term</CardTitle>
        </CardHeader>
        <CardContent>
          <AuthForm action={createCohort} submitLabel="Create term">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" placeholder="Cohort name" required />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="startsOn">Starts (optional)</Label>
                <Input id="startsOn" name="startsOn" type="date" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="endsOn">Ends (optional)</Label>
                <Input id="endsOn" name="endsOn" type="date" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="sortOrder">Sort order</Label>
                <Input
                  id="sortOrder"
                  name="sortOrder"
                  type="number"
                  defaultValue={0}
                />
              </div>
            </div>
          </AuthForm>
        </CardContent>
      </Card>
    </div>
  );
}
