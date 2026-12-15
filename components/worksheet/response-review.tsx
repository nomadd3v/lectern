import { Badge } from "@/components/ui/badge";
import { activityRows, type Answers, type CheckResult, type WorksheetForm, type WorksheetKey } from "@/lib/curriculum/worksheet-form";

/** Instructor view: each activity's student answers beside the answer key, auto-check marks on objective rows. */
export function ResponseReview({
  form,
  keyJson,
  answers,
  result,
}: {
  form: WorksheetForm;
  keyJson: WorksheetKey | null;
  answers: Answers;
  result: CheckResult | null;
}): React.ReactElement {
  return (
    <div className="mt-3 flex flex-col gap-4">
      {result && result.total > 0 && (
        <p className="text-sm font-semibold">
          Auto-checked: {result.correct} of {result.total} objective items correct
        </p>
      )}
      {form.activities.map((a, n) => {
        const rows = activityRows(a, answers[String(n)], keyJson?.[String(n)], result?.items[String(n)]);
        if (a.type === "take_home" && !rows[0]?.answer) return null;
        return (
          <section key={n} className="rounded-lg border border-border">
            <h4 className="border-b border-border bg-muted px-3 py-2 text-sm font-bold">
              {n + 1}. {a.title}
            </h4>
            <div className="hidden grid-cols-[1fr_1fr_1fr] gap-3 px-3 pt-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground sm:grid">
              <span>Item</span>
              <span>Student answer</span>
              <span>Key</span>
            </div>
            <ul className="divide-y divide-border">
              {rows.map((r, i) => (
                <li key={i} className="grid grid-cols-1 gap-1 px-3 py-2 text-sm sm:grid-cols-[1fr_1fr_1fr] sm:gap-3">
                  <span className="text-muted-foreground">{r.prompt}</span>
                  <span className="whitespace-pre-wrap">
                    {r.answer || <em className="text-muted-foreground">(blank)</em>}{" "}
                    {r.ok !== undefined && (
                      <Badge variant={r.ok ? "success" : "destructive"} className="ml-1 align-middle">
                        {r.ok ? "correct" : "wrong"}
                      </Badge>
                    )}
                  </span>
                  <span className="whitespace-pre-wrap text-foreground-soft">{r.key ?? <em className="text-muted-foreground">(open response)</em>}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
