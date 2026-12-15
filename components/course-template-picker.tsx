// Component: course template picker.
"use client";

import { useState } from "react";
import { BookOpen, Copy, FileText } from "lucide-react";
import { AuthForm } from "@/components/auth-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { createCourse } from "@/lib/actions/courses";
import { copyCourse, createCourseFromTemplate } from "@/lib/actions/course-templates";
import { cn } from "@/lib/utils";

type Template = "weekly" | "simple" | "copy";

const WEEK_OPTIONS = [4, 6, 8, 10, 12, 13, 16];

/**
 * "What kind of course is this?" picker for /courses/new. Each template
 * renders its own AuthForm bound to a different server action — only the
 * selected one is mounted, so useActionState never has to switch actions
 * mid-flight.
 */
export function CourseTemplatePicker({
  copyableCourses,
}: {
  copyableCourses: { id: string; title: string }[];
}): React.ReactElement {
  const [template, setTemplate] = useState<Template>("simple");

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Label className="mb-2 block">What kind of course is this?</Label>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <TemplateCard
            icon={<BookOpen className="h-5 w-5" />}
            title="Weekly course"
            description="A teaching series — we'll set up your weeks for you."
            selected={template === "weekly"}
            onClick={() => setTemplate("weekly")}
          />
          <TemplateCard
            icon={<FileText className="h-5 w-5" />}
            title="Simple course"
            description="Start empty and add lessons one at a time."
            selected={template === "simple"}
            onClick={() => setTemplate("simple")}
          />
          <TemplateCard
            icon={<Copy className="h-5 w-5" />}
            title="Copy an existing course"
            description="Re-teach a past course. Copies lessons, quizzes and assignments — not students."
            selected={template === "copy"}
            disabled={copyableCourses.length === 0}
            onClick={() => setTemplate("copy")}
          />
        </div>
      </div>

      {template === "simple" && (
        <AuthForm action={createCourse} submitLabel="Create course">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="title">Title</Label>
            <Input
              id="title"
              name="title"
              placeholder="e.g. Old Testament Survey"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              name="description"
              placeholder="What will students learn?"
            />
          </div>
        </AuthForm>
      )}

      {template === "weekly" && (
        <AuthForm action={createCourseFromTemplate} submitLabel="Create course">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="weekly-title">Title</Label>
            <Input
              id="weekly-title"
              name="title"
              placeholder="e.g. Old Testament Survey"
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="weekly-description">Description</Label>
            <Textarea
              id="weekly-description"
              name="description"
              placeholder="What will students learn?"
            />
          </div>
          <div className="flex max-w-40 flex-col gap-1.5">
            <Label htmlFor="weeks">How many weeks?</Label>
            <select
              id="weeks"
              name="weeks"
              defaultValue={16}
              className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            >
              {WEEK_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-muted-foreground">
            We&apos;ll add a numbered &ldquo;Week&rdquo; lesson for every week
            so you&apos;re never staring at a blank page.
          </p>
        </AuthForm>
      )}

      {template === "copy" && (
        <AuthForm action={copyCourse} submitLabel="Copy course">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="sourceCourseId">Copy which course?</Label>
            <select
              id="sourceCourseId"
              name="sourceCourseId"
              required
              className="h-9 rounded-md border border-input bg-card px-3 text-sm"
            >
              {copyableCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
          <p className="text-xs text-muted-foreground">
            Lessons, assignments, and quizzes copy into a new hidden course.
            Students, submissions, and grades never do.
          </p>
        </AuthForm>
      )}

      <p className="text-xs text-muted-foreground">
        Courses start hidden — students can&apos;t see them until you go live.
      </p>
    </div>
  );
}

function TemplateCard({
  icon,
  title,
  description,
  selected,
  disabled,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50",
        selected ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"
      )}
    >
      <div className="text-primary">{icon}</div>
      <p className="text-sm font-semibold">{title}</p>
      <p className="text-xs text-muted-foreground">{description}</p>
    </button>
  );
}
