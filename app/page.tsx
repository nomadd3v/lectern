// Public landing page: hero, program overview, tuition, FAQ and structured data.
import Image from "next/image";
import Link from "next/link";
import {
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  Clock3,
  MapPin,
  Mail,
  ArrowRight,
  MonitorPlay,
  Phone,
} from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { Button } from "@/components/ui/button";
import { RequestInfo } from "@/components/request-info";
import { getProfile } from "@/lib/auth";
import {
  ATTENDANCE_RULE,
  COURSE_WORK,
  COURSE_WORK_NOTE,
  CORE_PROGRAMME,
  DIPLOMA_LINE,
  READING_ADVISORY,
} from "@/lib/program";
import { RECORDING_NOTICE } from "@/lib/billing-terms";

const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://lms.example.edu";

/**
 * Public marketing landing for Example Seminary — the SEO portal into the LMS
 * (canonical host: lms.example.edu). Every claim here is lifted from the
 * church's own Example Seminary FAQ page on example.edu; do not invent program
 * facts. When those change, edit this file, not the copy in the components.
 */
export const metadata = {
  title: "Example Seminary — Graduate-Level Theological Training in Anytown",
  description:
    "Example Seminary equips men and women for ministry with rigorous, graduate-level theological training. Start today, Recorded, $175 a course: watch on your own schedule, one new lesson a week. Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), $280. No diploma is required.",
  alternates: { canonical: SITE_URL },
  openGraph: {
    title: "Example Seminary — Anytown, SC",
    description:
      "Rigorous theological training for pastors, planters, missionaries, and teachers. Start today, Recorded, $175. Live classes with Pastor Rivera begin in March 2027. Apply online.",
    url: SITE_URL,
    siteName: "Example Seminary",
    type: "website",
  },
};

/**
 * The hero photograph: the Example worship photo (cropped from the site
 * hero-1 flyer, same file the host platform tenant theme uses), 1600px WebP.
 */
const HERO_IMAGE = "/brand/worship.webp";

const AT_A_GLANCE = [
  { icon: CalendarDays, label: "Start today, Recorded, $175" },
  { icon: BookOpen, label: "16 weeks per course" },
  { icon: MonitorPlay, label: "Live classes begin March 2027" },
  { icon: ClipboardCheck, label: "No diploma required" },
];

const CALLINGS = [
  "Currently serving as a pastor, or sensing a call to pastoral ministry",
  "Called to plant churches or to missionary service",
  "Gifted to teach, and wanting to rightly divide the Word of God",
  "Serving in apostolic or prophetic ministry and wanting a stronger biblical and theological foundation",
];

const RHYTHM = [
  {
    icon: CalendarDays,
    title: "Start today, Recorded, $175",
    body: "Take any course Recorded and begin right away: one new lesson a week, watched on your own schedule. Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), $280, starting with Hermeneutics.",
  },
  {
    icon: BookOpen,
    title: "16 weeks per course",
    body: "Each course runs 16 weeks. Recorded moves at a steady weekly pace, and you can start any day.",
  },
  {
    icon: Clock3,
    title: "2–4 hours of reading a week",
    body: "Plan on 2 to 4 hours of reading a week outside of class. Worksheets are optional.",
  },
  {
    icon: MonitorPlay,
    title: "Recorded now, Live from March 2027",
    body: "Until March 2027 every course is taken Recorded. Once Live classes begin, a missed class is made up by watching the recording. " + RECORDING_NOTICE,
  },
];

const FACULTY = [
  {
    name: "Sample Instructor",
    role: "Founder and Lead Instructor",
    photo: "/faculty/sample.jpg",
    bio: [
      "Sample Instructor is a placeholder profile. Replace this text with the biography of a real faculty member when configuring a deployment.",
      "Keep each paragraph short; the page renders every entry in this list as its own paragraph.",
    ],
  },
];

const TUITION = [
  {
    label: "Recorded, per course: start today",
    value: "$175",
    note: "or 4 payments of $50 ($200). Watch on your own schedule, one new lesson a week.",
  },
  {
    label: "Live, per course: begins March 2027",
    value: "$280",
    note: "or 4 payments of $75 ($300). Live classes with Pastor Rivera begin in March 2027 (in the room or on Zoom), starting with Hermeneutics. Includes the recordings.",
  },
  { label: "Registration fee", value: "None", note: "textbooks are purchased separately" },
];

const FAQS = [
  {
    q: "Do I need previous Bible college?",
    a: "No. Most seminaries require a bachelor's degree for admission, and Example Seminary does not. " + READING_ADVISORY + " Many faithful pastors, teachers, missionaries, and ministry leaders have never had the opportunity to earn a college degree, and cannot leave their churches or families for full-time study.",
  },
  {
    q: "Can I work while attending?",
    a: "Yes. The program is designed for working adults and those already serving in ministry. You can continue in your pastorate, ministry, or career. You can start today by taking a course Recorded and watching whenever you like. Live classes with Pastor Rivera begin in March 2027 (one two-hour class a week, in the room or on Zoom); every live class is recorded, so a missed class is made up by watching the recording.",
  },
  {
    q: "Will there be homework?",
    a: "The homework is the reading: roughly 2 to 4 hours a week outside of class. Worksheets are optional and for your own benefit, and each course has one short paper.",
  },
  {
    q: "How do I pay for classes?",
    a: "Each course is paid by card, in full or in four installments. Recorded, which you can start today, is $175 in full or 4 payments of $50 ($200). Live opens with the March 2027 semester at $280 in full or 4 payments of $75 ($300). Each payment unlocks the next four weeks of lessons. There is no registration fee. Every fee is non-refundable, including installments already paid. Textbooks are purchased separately.",
  },
  {
    q: "How is a course graded?",
    a: COURSE_WORK.join(". ") + ". " + COURSE_WORK_NOTE,
  },
  {
    q: "What if I miss a class?",
    a: ATTENDANCE_RULE + " " + RECORDING_NOTICE,
  },
  {
    q: "Is Example Seminary accredited?",
    a: "Example Seminary is not currently accredited. A diploma on completing all five core courses is intended; students who complete a course receive a certificate of completion. Many colleges and seminaries recognize prior learning through certificates, ministry training, and professional experience when evaluating transfer or advanced standing, though transfer credit is always determined by the receiving institution.",
  },
];

/** Schema.org markup so search engines read this as a real school, not a page. */
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "EducationalOrganization",
  name: "Example Seminary",
  url: SITE_URL,
  parentOrganization: { "@type": "Church", name: "Example Church" },
  description:
    "Graduate-level theological education equipping men and women to accurately handle the Word of God and faithfully serve in ministry.",
  address: {
    "@type": "PostalAddress",
    streetAddress: "100 Main Street",
    addressLocality: "Anytown",
    addressRegion: "SC",
    postalCode: "00000",
    addressCountry: "US",
  },
  telephone: "+1-555-010-0100",
  email: "seminary@example.test",
};

export default async function LandingPage(): Promise<React.ReactElement> {
  const profile = await getProfile();

  return (
    <div className="glass flex min-h-screen flex-col">
      <GlassBackdrop />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
      />

      <header className="glass-header sticky top-0 z-20">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-6">
          <Link
            href="/"
            className="focus-ring flex items-center gap-2.5 rounded-md font-display text-lg font-black tracking-[-0.01em]"
          >
            <BrandMark plate className="h-9 w-9" />
            Example Seminary
          </Link>
          <nav className="flex items-center gap-1 sm:gap-2">
            {[
              { href: "/program", label: "Program" },
              { href: "#tuition", label: "Tuition" },
              { href: "/what-we-believe", label: "What we believe" },
            ].map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className="focus-ring hidden rounded-md px-3 py-2 text-sm font-semibold text-foreground-soft transition-colors hover:bg-muted hover:text-foreground md:block"
              >
                {l.label}
              </Link>
            ))}
            <span aria-hidden className="mx-1 hidden h-5 w-px bg-border md:block" />
            {profile ? (
              <Link href="/dashboard">
                <Button>Go to Dashboard</Button>
              </Link>
            ) : (
              <>
                {/* Never hide this on mobile: there is no hamburger menu, so
                    `hidden sm:block` left phone visitors with no way to sign in
                    at all — they had to know the /login URL. */}
                <Link href="/login">
                  <Button variant="ghost">Sign in</Button>
                </Link>
                <Link href="/apply">
                  <Button>Apply now</Button>
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero — the host platform Glass: the worship photo in a 28px frosted card with
            a theme-aware scrim (text >= 9:1 anywhere on it), accent pill CTAs and
            a glass at-a-glance strip underneath. */}
        <section className="mx-auto max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6">
          <div className="relative overflow-hidden rounded-[28px] border border-[var(--g-card-line)] shadow-[var(--g-shadow)]">
            <Image
              src={HERO_IMAGE}
              alt=""
              fill
              priority
              sizes="(min-width: 1152px) 1104px, 100vw"
              className="object-cover"
            />
            <div
              aria-hidden
              className="g-scrim absolute inset-0"
            />
            <div className="relative flex min-h-[600px] flex-col justify-end px-6 pb-8 pt-40 sm:min-h-[620px] sm:px-12 sm:pb-12 sm:pt-56">
              <p className="inline-flex w-fit items-center gap-2 rounded-full border border-border-strong bg-[var(--g-chip)] px-3 py-1.5 text-[12px] font-bold uppercase tracking-[0.12em] text-foreground backdrop-blur-md">
                <BrandMark className="h-4 w-4" />
                Example Church · Anytown, SC
              </p>
              <h1 className="mt-5 max-w-[17ch] text-[36px] font-extrabold leading-[1.05] tracking-[-0.035em] text-foreground sm:text-[56px]">
                Rigorous theological training for the work God has called you to.
              </h1>
              <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-foreground-soft">
                Example Seminary provides graduate-level theological education
                focused on one thing: equipping men and women to accurately handle
                the Word of God and faithfully serve in ministry — without leaving
                the church, family, or job God has already placed you in.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link href="/apply">
                  <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">
                    Start your application
                  </Button>
                </Link>
                <Link href="#tuition">
                  <Button
                    size="lg"
                    variant="outline"
                    className="rounded-full border-border-strong bg-[var(--g-chip)] px-7 text-foreground backdrop-blur-md hover:bg-card"
                  >
                    Tuition
                  </Button>
                </Link>
              </div>
            </div>
          </div>

          <div className="glass-card mt-4 grid grid-cols-2 gap-x-4 gap-y-5 px-5 py-5 sm:mt-5 sm:grid-cols-4 sm:px-7">
            {AT_A_GLANCE.map(({ icon: Icon, label }) => (
              <div key={label} className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft ring-1 ring-border">
                  <Icon className="h-[18px] w-[18px] text-primary-ink" />
                </span>
                <span className="text-[14.5px] font-bold leading-snug text-foreground">
                  {label}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Who should apply */}
        <section className="mx-auto max-w-5xl px-6 py-20">
          <p className="eyebrow mb-2">Admissions</p>
          <h2 className="text-[30px] font-extrabold tracking-[-0.03em] sm:text-[36px]">Who should apply</h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">
            Example Seminary is not a Bible college offering a broad range of
            subjects or liberal arts courses. It is intentionally focused on
            preparing men and women for leadership in the local church,
            missions, church planting, and other biblical ministries and
            organizations. The coursework is rigorous and requires significant
            reading, study, and personal discipline.
          </p>
          <ul className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {CALLINGS.map((item) => (
              <li
                key={item}
                className="glass-card p-5 text-sm leading-relaxed"
              >
                {item}
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-3xl text-muted-foreground">
            If your desire is to know God&apos;s Word more deeply, proclaim it
            more faithfully, and lead others with biblical conviction and
            Spirit-empowered ministry, Example Seminary is designed to help equip
            you for that calling.
          </p>
        </section>

        {/* Request info: a lighter first step than the full application. */}
        <section className="mx-auto max-w-xl px-6 pb-4">
          <RequestInfo id="request-info" />
        </section>

        {/* Rhythm of the program */}
        <section className="border-y border-border bg-[var(--g-band)]">
          <div className="mx-auto max-w-5xl px-6 py-20">
            <p className="eyebrow mb-2">The program</p>
            <h2 className="text-[30px] font-extrabold tracking-[-0.03em] sm:text-[36px]">
              How the program works
            </h2>
            <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2">
              {RHYTHM.map(({ icon: Icon, title, body }) => (
                <div
                  key={title}
                  className="glass-card p-6"
                >
                  <Icon className="h-7 w-7 text-primary" />
                  <h3 className="mt-4 font-display text-lg font-bold">
                    {title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Core programme courses — the full descriptions and objectives live on
            /program; these cards are the door to them (the client, 2026-08-26). */}
        <section id="courses" className="mx-auto max-w-5xl px-6 py-20">
          <p className="eyebrow mb-2">Core programme</p>
          <h2 className="text-[30px] font-extrabold tracking-[-0.03em] sm:text-[36px]">Core programme</h2>
          <p className="mt-4 max-w-3xl text-muted-foreground">
            Five core courses, taken in this order: Hermeneutics, Homiletics,
            Church History, Old Testament Survey and New Testament Survey. Each
            course is 16 weeks, and each one
            carries its own reading list, one short paper, and an open-book
            midterm and final. {DIPLOMA_LINE}
          </p>
          <ol className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {CORE_PROGRAMME.map((course, i) => (
              <li
                key={course.title}
                className="glass-card flex flex-col p-6"
              >
                <span className="font-display text-sm font-black text-primary">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="mt-1 font-display text-xl font-black">
                  {course.title}
                </h3>
                <div className="mt-2 flex flex-col gap-1 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <Clock3 className="h-4 w-4 shrink-0 text-primary" />
                    {course.length}
                  </span>
                </div>
                <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                  {course.summary}
                </p>
              </li>
            ))}
          </ol>
          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link href="/program">
              <Button size="lg">
                Full descriptions &amp; objectives
                <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
            <p className="text-sm text-muted-foreground">
              Course descriptions, objectives, and required texts for all five.
            </p>
          </div>
        </section>

        {/* Faculty */}
        <section className="border-y border-border bg-[var(--g-band)]">
          <div className="mx-auto max-w-5xl px-6 py-20">
            <p className="eyebrow mb-2">Faculty</p>
            <h2 className="text-[30px] font-extrabold tracking-[-0.03em] sm:text-[36px]">
              Meet the faculty
            </h2>
            <div className="mt-10 grid max-w-3xl gap-6">
              {FACULTY.map((person) => (
                <div
                  key={person.name}
                  className="glass-card p-6"
                >
                  <div className="flex items-center gap-4">
                    <Image
                      src={person.photo}
                      alt={person.name}
                      width={96}
                      height={96}
                      className="h-20 w-20 shrink-0 rounded-full object-cover ring-2 ring-primary/20"
                    />
                    <div>
                      <h3 className="font-display text-xl font-black">
                        {person.name}
                      </h3>
                      <p className="mt-1 text-sm font-semibold text-primary">
                        {person.role}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-3">
                    {person.bio.map((para) => (
                      <p
                        key={para.slice(0, 40)}
                        className="text-sm leading-relaxed text-muted-foreground"
                      >
                        {para}
                      </p>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Tuition */}
        <section id="tuition" className="mx-auto max-w-5xl px-6 py-20">
          <div>
            <p className="eyebrow mb-2">Cost</p>
            <h2 className="text-[30px] font-extrabold tracking-[-0.03em] sm:text-[36px]">Tuition</h2>
          </div>
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {TUITION.map(({ label, value, note }) => (
              <div
                key={label}
                className="glass-card p-5"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {label}
                </p>
                <p className="mt-2 font-display text-2xl font-black text-primary">
                  {value}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">{note}</p>
              </div>
            ))}
          </div>

          <p className="mt-6 text-xs text-muted-foreground">
            Tuition figures exclude required textbooks. Each payment unlocks the
            next four weeks of lessons. Every fee is non-refundable, including
            installments already paid. {RECORDING_NOTICE}
          </p>
        </section>

        {/* FAQ */}
        <section className="border-t border-border bg-[var(--g-band)]">
          <div className="mx-auto max-w-3xl px-6 py-20">
            <p className="eyebrow mb-2">Questions</p>
            <h2 className="text-[30px] font-extrabold tracking-[-0.03em] sm:text-[36px]">
              Frequently asked questions
            </h2>
            <div className="mt-8 glass-card divide-y divide-border">
              {FAQS.map(({ q, a }) => (
                <details key={q} className="group px-6 py-5">
                  <summary className="cursor-pointer list-none font-display font-bold marker:hidden">
                    <span className="flex items-center justify-between gap-4">
                      {q}
                      <span className="text-primary transition-transform group-open:rotate-45">
                        +
                      </span>
                    </span>
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
                    {a}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Closing CTA */}
        <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
          <div className="glass-card relative overflow-hidden px-6 py-16 text-center sm:py-20">
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 [background:radial-gradient(70%_120%_at_50%_0%,var(--g-glow),transparent_70%)]"
            />
            <div className="relative mx-auto max-w-3xl">
              <h2 className="text-3xl font-extrabold tracking-[-0.03em] text-foreground sm:text-4xl">
                Apply to Example Seminary
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-foreground-soft">
                Enter your email and we&apos;ll send a secure link to start your
                application. No diploma is required. Some of the reading is advanced and may be difficult without a high-school reading level.
              </p>
              <div className="mt-8 flex justify-center">
                <Link href="/apply">
                  <Button size="lg" className="glass-accent rounded-full px-7 font-bold hover:bg-[#6d2ff7]">
                    Start your application
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-[var(--g-band)]">
        <div className="mx-auto grid grid-cols-1 max-w-5xl gap-8 px-6 py-10 text-sm text-muted-foreground sm:grid-cols-3">
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 font-bold text-foreground">
              <BrandMark className="h-5 w-5" />
              Example Seminary
            </div>
            <a href="https://example.edu" className="hover:text-primary">
              A ministry of Example Church
            </a>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-foreground">
              Contact
            </p>
            <span className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
              100 Main Street, Anytown, ST 00000
            </span>
            <a
              href="tel:+15550100100"
              className="flex items-center gap-2 hover:text-primary"
            >
              <Phone className="h-4 w-4 shrink-0" />
              (555) 010-0100
            </a>
            <a
              href="mailto:seminary@example.test"
              className="flex items-center gap-2 hover:text-primary"
            >
              <Mail className="h-4 w-4 shrink-0" />
              seminary@example.test
            </a>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-foreground">
              Explore
            </p>
            <Link href="/program" className="hover:text-primary">
              Core Programme
            </Link>
            <Link href="/what-we-believe" className="hover:text-primary">
              What We Believe
            </Link>
            <Link href="/privacy" className="hover:text-primary">
              Privacy
            </Link>
            <a href="https://example.edu" className="hover:text-primary">
              example.edu
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
