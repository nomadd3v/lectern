// Page for `/courses/[courseId]/manage/categories`.
import { Trash2 } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { ConfirmButton } from "@/components/confirm-button";
import { GradeCategorySelect } from "@/components/grade-category-select";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  createGradeCategory,
  createManualItem,
  deleteGradeCategory,
  deleteManualItem,
  updateGradeCategory,
  updateManualItem,
} from "@/lib/actions/grade-categories";
import { requireCourseInstructor } from "@/lib/auth";
import { courseGradeInputs } from "@/lib/gradebook";
import { weightTotal } from "@/lib/grades";

export const metadata = { title: "Grade categories" };

export default async function GradeCategoriesPage({
  params,
}: {
  params: Promise<{ courseId: string }>;
}): Promise<React.ReactElement> {
  const { courseId } = await params;
  await requireCourseInstructor(courseId);

  const { categories, assignments, quizzes, manualItems } =
    await courseGradeInputs(courseId);
  const total = weightTotal(categories);
  const totalOff = categories.length > 0 && Math.abs(total - 100) > 0.001;

  const rows = [
    ...assignments.map((a) => ({
      kind: "assignment" as const,
      id: a.id,
      title: a.title,
      categoryId: a.category_id,
    })),
    ...quizzes.map((q) => ({
      kind: "quiz" as const,
      id: q.id,
      title: q.title,
      categoryId: q.category_id,
    })),
    ...manualItems.map((m) => ({
      kind: "manual" as const,
      id: m.id,
      title: m.title,
      categoryId: m.category_id,
    })),
  ];
  const uncategorized = rows.filter((r) => !r.categoryId).length;

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Grade categories</CardTitle>
          <CardDescription>
            Weight this course&rsquo;s work the way its syllabus does (e.g.
            Midterm 30%, Final 40%, Participation 30%).
            Categories belong to this course only. A category&rsquo;s score is
            the average of its graded items; the course grade is the weighted
            sum, rescaled across the categories that actually have graded work
            — so an ungraded Final Exam never drags the running grade down.
            <strong className="mt-2 block text-foreground">
              Define no categories and nothing changes: the course keeps the
              plain average of all graded items.
            </strong>
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No categories yet — this course uses a flat average of every
              graded item.
            </p>
          ) : (
            <p
              className={
                totalOff
                  ? "text-sm font-medium text-destructive"
                  : "text-sm text-muted-foreground"
              }
              role={totalOff ? "alert" : undefined}
            >
              Weights total {total}%
              {totalOff
                ? " — they should add up to 100%. Grades still compute (weights are rescaled), but the numbers will not match the syllabus."
                : " ✓"}
            </p>
          )}

          {categories.map((c) => (
            <details
              key={c.id}
              className="rounded-md border border-border px-4 py-3"
            >
              <summary className="flex cursor-pointer items-center gap-3 text-sm">
                <span className="font-medium">{c.name}</span>
                <span className="text-muted-foreground">{c.weight}%</span>
                <span className="ml-auto text-xs text-muted-foreground">
                  {rows.filter((r) => r.categoryId === c.id).length} item(s) ·
                  edit
                </span>
              </summary>
              <div className="mt-4 flex flex-col gap-4">
                <AuthForm action={updateGradeCategory} submitLabel="Save category">
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="categoryId" value={c.id} />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`name-${c.id}`}>Name</Label>
                      <Input
                        id={`name-${c.id}`}
                        name="name"
                        defaultValue={c.name}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`weight-${c.id}`}>Weight (%)</Label>
                      <Input
                        id={`weight-${c.id}`}
                        name="weight"
                        type="number"
                        step="0.001"
                        min={0}
                        max={100}
                        defaultValue={c.weight}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`sort-${c.id}`}>Sort order</Label>
                      <Input
                        id={`sort-${c.id}`}
                        name="sortOrder"
                        type="number"
                        defaultValue={c.sortOrder}
                      />
                    </div>
                  </div>
                </AuthForm>
                <form action={deleteGradeCategory}>
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="categoryId" value={c.id} />
                  <ConfirmButton
                    size="sm"
                    message={`Remove category “${c.name}”? Its items keep their scores but stop counting toward the weighted grade until you re-file them.`}
                  >
                    <Trash2 className="h-4 w-4" /> Remove category
                  </ConfirmButton>
                </form>
              </div>
            </details>
          ))}

          <div className="rounded-md border border-dashed border-border px-4 py-3">
            <p className="mb-3 text-sm font-medium">New category</p>
            <AuthForm action={createGradeCategory} submitLabel="Add category">
              <input type="hidden" name="courseId" value={courseId} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" name="name" placeholder="Participation" required />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="weight">Weight (%)</Label>
                  <Input
                    id="weight"
                    name="weight"
                    type="number"
                    step="0.001"
                    min={0}
                    max={100}
                    defaultValue={10}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sortOrder">Sort order</Label>
                  <Input
                    id="sortOrder"
                    name="sortOrder"
                    type="number"
                    defaultValue={categories.length}
                  />
                </div>
              </div>
            </AuthForm>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Manually graded items</CardTitle>
          <CardDescription>
            For work with nothing to submit — class participation, a live
            sermon presentation. Students never see a submission form; you score
            these directly in the gradebook grid. Clearing a score leaves the
            item ungraded rather than deleting anything.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {manualItems.length === 0 && (
            <p className="text-sm text-muted-foreground">
              None yet — add one below (e.g. &ldquo;Participation&rdquo;, 100
              points).
            </p>
          )}
          {manualItems.map((m) => (
            <details
              key={m.id}
              className="rounded-md border border-border px-4 py-3"
            >
              <summary className="flex cursor-pointer items-center gap-3 text-sm">
                <span className="font-medium">{m.title}</span>
                <span className="text-muted-foreground">
                  /{m.points_possible}
                </span>
                <span className="ml-auto text-xs text-muted-foreground">edit</span>
              </summary>
              <div className="mt-4 flex flex-col gap-4">
                <AuthForm action={updateManualItem} submitLabel="Save item">
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="itemId" value={m.id} />
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`mtitle-${m.id}`}>Title</Label>
                      <Input
                        id={`mtitle-${m.id}`}
                        name="title"
                        defaultValue={m.title}
                        required
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`mpts-${m.id}`}>Points</Label>
                      <Input
                        id={`mpts-${m.id}`}
                        name="pointsPossible"
                        type="number"
                        step="0.01"
                        min={0.01}
                        defaultValue={m.points_possible}
                      />
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`mcat-${m.id}`}>Category</Label>
                      <select
                        id={`mcat-${m.id}`}
                        name="categoryId"
                        defaultValue={m.category_id ?? ""}
                        className="h-9 rounded-md border border-input bg-card px-2 text-sm"
                      >
                        <option value="">— none —</option>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`msort-${m.id}`}>Sort order</Label>
                      <Input
                        id={`msort-${m.id}`}
                        name="sortOrder"
                        type="number"
                        defaultValue={m.sort_order}
                      />
                    </div>
                  </div>
                </AuthForm>
                <form action={deleteManualItem}>
                  <input type="hidden" name="courseId" value={courseId} />
                  <input type="hidden" name="itemId" value={m.id} />
                  <ConfirmButton
                    size="sm"
                    message={`Remove “${m.title}”? Scores already entered are kept in the database but stop counting.`}
                  >
                    <Trash2 className="h-4 w-4" /> Remove item
                  </ConfirmButton>
                </form>
              </div>
            </details>
          ))}

          <div className="rounded-md border border-dashed border-border px-4 py-3">
            <p className="mb-3 text-sm font-medium">New manual item</p>
            <AuthForm action={createManualItem} submitLabel="Add item">
              <input type="hidden" name="courseId" value={courseId} />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="mtitle">Title</Label>
                  <Input
                    id="mtitle"
                    name="title"
                    placeholder="Participation"
                    required
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="mpts">Points</Label>
                  <Input
                    id="mpts"
                    name="pointsPossible"
                    type="number"
                    step="0.01"
                    min={0.01}
                    defaultValue={100}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="mcat">Category</Label>
                  <select
                    id="mcat"
                    name="categoryId"
                    defaultValue=""
                    className="h-9 rounded-md border border-input bg-card px-2 text-sm"
                  >
                    <option value="">— none —</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="msort">Sort order</Label>
                  <Input
                    id="msort"
                    name="sortOrder"
                    type="number"
                    defaultValue={manualItems.length}
                  />
                </div>
              </div>
            </AuthForm>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Which category is each item in?</CardTitle>
          <CardDescription>
            {categories.length === 0
              ? "Add a category above before filing items."
              : uncategorized > 0
                ? `${uncategorized} item(s) are in no category — they show on student grade pages but do NOT count toward the weighted course grade.`
                : "Every item is filed. ✓"}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rows.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No assignments, quizzes, or manual items in this course yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Category</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={`${r.kind}:${r.id}`}>
                    <TableCell className="font-medium">{r.title}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {r.kind}
                    </TableCell>
                    <TableCell>
                      <GradeCategorySelect
                        courseId={courseId}
                        itemKind={r.kind}
                        itemId={r.id}
                        categoryId={r.categoryId}
                        categories={categories}
                      />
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
