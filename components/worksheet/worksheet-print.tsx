import { activityRows, type Answers, type WorksheetForm } from "@/lib/curriculum/worksheet-form";

/**
 * Static, printable layout. Items keep the canonical form order (no per-attempt shuffle). Blanks
 * are ruled lines; if the student has answered, their answer is printed in place of the line.
 */
export function WorksheetPrint({
  title,
  form,
  answers,
  studentName,
  date,
}: {
  title: string;
  form: WorksheetForm;
  answers: Answers;
  studentName: string;
  date: string;
}): React.ReactElement {
  return (
    <article className="rounded-[14px] border border-border bg-white p-6 text-[15px] leading-relaxed text-black print:border-0 print:p-0">
      <h2 className="font-display text-2xl font-black">{title}</h2>
      <p className="mt-2 text-sm">
        <strong>Name:</strong> {studentName || "______________________"} &nbsp;&nbsp; <strong>Date:</strong> {date || "__________"}
      </p>
      {form.intro && <p className="mt-3">{form.intro}</p>}
      {form.activities.map((a, n) => {
        const rows = activityRows(a, answers[String(n)]);
        return (
          <section key={n} className="mt-6 break-inside-avoid">
            <h3 className="text-lg font-bold">
              {n + 1}. {a.title}
            </h3>
            {a.hint && <p className="text-sm italic">{a.hint}</p>}
            {a.type === "case_study" && <blockquote className="my-2 border-l-4 border-gray-400 pl-3">{a.scenario}</blockquote>}
            {a.type === "memory_verse" && a.text && <blockquote className="my-2 border-l-4 border-gray-400 pl-3">{a.text}</blockquote>}
            {a.type === "fill_blank" && a.wordBank && <p className="my-2"><strong>Word bank:</strong> {a.wordBank.join(" · ")}</p>}
            {a.type === "matching" && (
              <ol className="my-2 list-[upper-alpha] pl-6">{a.rights.map((r, i) => <li key={i}>{r}</li>)}</ol>
            )}
            {a.type === "take_home" ? (
              <div className="mt-1">
                <p><strong>For the parent or leader:</strong> {a.forParent}</p>
                <ul className="ml-5 list-disc">{a.conversation.map((t, i) => <li key={i}>{t}</li>)}</ul>
                <p><strong>Try this at home:</strong> {a.activity}</p>
              </div>
            ) : (
              <ol className="mt-1 flex flex-col gap-3">
                {rows.map((r, i) => (
                  <li key={i} className="list-inside list-decimal">
                    <span>{r.prompt}</span>
                    <div className={"mt-1 min-h-7 border-b border-black " + (r.answer ? "whitespace-pre-wrap font-medium" : "")}>{r.answer}</div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </article>
  );
}
