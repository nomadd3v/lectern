// Page for `/program`.
import Link from "next/link";
import { Clock3, BookOpen, Target } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import {
  ATTENDANCE_RULE,
  COURSE_WORK,
  COURSE_WORK_NOTE,
  CORE_PROGRAMME,
  DIPLOMA_LINE,
  LIVE_OPENS_NOTE,
  START_TODAY_LINE,
  READING_ADVISORY,
} from "@/lib/program";
import { RECORDING_NOTICE } from "@/lib/billing-terms";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

export const metadata = {
  title: "Core Programme — Example Seminary",
  description:
    "The five core courses at Example Seminary, in order: Hermeneutics, Homiletics, Church History, Old Testament Survey and New Testament Survey. Each is 16 weeks. Start today, Recorded, $175. Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), $280.",
  alternates: { canonical: `${SITE_URL}/program` },
};

/**
 * Public core programme overview. the client asked for a QR code pointing at this
 * (the LMS course records are drafts behind auth, so a prospective student can
 * never see them) — it's what someone scans at an open house to find out what
 * they'd actually be studying.
 */
export default function ProgramPage(): React.ReactElement {
  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-lg font-extrabold tracking-[-0.02em]"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
          <Link href="/apply">
            <Button size="sm" className="glass-accent rounded-full px-4 font-bold hover:bg-[#6d2ff7]">Apply</Button>
          </Link>
        </div>
      </header>

      <main className="flex-1">
        <section className="mx-auto max-w-4xl px-4 pt-6 sm:px-6"><div className="relative overflow-hidden rounded-[28px] border border-[var(--g-card-line)] bg-[image:var(--g-panel)] px-6 py-14 text-center shadow-[var(--g-shadow)]">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-foreground-soft">
            Missional Pastor-Missionary Track
          </p>
          <h1 className="mx-auto mt-3 max-w-2xl text-4xl font-extrabold tracking-[-0.035em] text-foreground sm:text-5xl">
            Core Programme
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-foreground-soft">
            Five core courses, taken in this order. Each is 16 weeks.
            {START_TODAY_LINE} {LIVE_OPENS_NOTE} {DIPLOMA_LINE}
          </p>
        </div></section>

        <div className="mx-auto max-w-4xl px-6 py-14">
          <ol className="flex flex-col gap-6">
            {CORE_PROGRAMME.map((course, i) => (
              <li
                key={course.title}
                className="glass-card p-6"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-display text-sm font-black text-primary">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h2 className="text-2xl font-extrabold tracking-[-0.025em]">
                    {course.title}
                  </h2>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Clock3 className="h-4 w-4 text-primary" />
                    {course.length}
                  </span>
                </div>
                <div className="mt-4 leading-relaxed">
                  <Markdown>{course.description}</Markdown>
                </div>
                <div className="mt-5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <Target className="h-3.5 w-3.5" />
                    Course objectives
                  </p>
                  <ul className="mt-2 flex flex-col gap-1.5">
                    {course.objectives.map((objective) => (
                      <li key={objective} className="flex gap-2 text-sm">
                        <span aria-hidden className="text-primary">
                          •
                        </span>
                        <div className="min-w-0 [&_p]:m-0">
                          <Markdown>{objective}</Markdown>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="mt-5">
                  <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <BookOpen className="h-3.5 w-3.5" />
                    Core texts
                  </p>
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {course.texts.map((t) => (
                      <li key={t} className="text-sm text-muted-foreground">
                        {t}
                      </li>
                    ))}
                  </ul>
                </div>
              </li>
            ))}
          </ol>

          <div className="glass-card mt-10 flex flex-col gap-3 p-6 text-sm text-muted-foreground">
            <h2 className="font-display text-lg font-black text-foreground">Course work, every course</h2>
            <ul className="flex flex-col gap-1">
              {COURSE_WORK.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p>{COURSE_WORK_NOTE}</p>
            <p>
              Each course runs 16 weeks and expects two to
              four hours of reading a week. Once Live classes begin in March 2027, each course
              also meets for one two-hour live class a week. Students also
              serve in a local church throughout the program.
            </p>
            <p>{ATTENDANCE_RULE}</p>
            <p>{RECORDING_NOTICE}</p>
          </div>

          <div className="glass-card mt-10 p-6 text-center">
            <h2 className="font-display text-xl font-black">
              Ready to apply?
            </h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              {READING_ADVISORY} You can submit your application before you
              have every document in hand.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-3">
              <Link href="/apply">
                <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">Start your application</Button>
              </Link>
              <Link href="/">
                <Button size="lg" variant="outline" className="rounded-full">
                  About the seminary
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-border bg-[var(--g-band)] py-6 text-center text-sm text-muted-foreground">
        Example Church · 100 Main Street, Anytown, ST · example.edu ·{" "}
        <Link href="/privacy" className="underline underline-offset-4 hover:text-primary">
          Privacy
        </Link>
      </footer>
    </div>
  );
}
