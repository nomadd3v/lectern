// Component: application form.
"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  submitApplication,
  amendApplication,
  saveApplicationDraft,
  saveApplicationDraftByCapability,
  submitApplicationByCapability,
} from "@/lib/actions/applications";
import type { ApplicationInput } from "@/lib/actions/applications";
import {
  APPLICATION_AGREEMENTS,
  APPLICATION_SECTIONS,
  EDUCATION_LEVEL_LABELS,
  HEARD_ABOUT_LABELS,
  RETIRED_HEARD_ABOUT,
  TUITION_TERMS,
  missingRequiredAnswers,
} from "@/lib/applications-fields";
import type { FieldDef } from "@/lib/applications-fields";
import { READING_ADVISORY } from "@/lib/program";
import { CAPABILITY_ENDED_MESSAGE } from "@/lib/apply-capability-copy";
import { STORAGE_BUCKET, applicationDocPath } from "@/lib/storage-paths";
import { createClient } from "@/lib/supabase/client";
import { MobileUploadPanel } from "@/components/mobile-upload-panel";
import type { MobileFile } from "@/lib/actions/mobile-upload";
import { formatDate } from "@/lib/utils";

const MAX_BYTES = 50 * 1024 * 1024;
const CAP_STORE = "ign-apply-draft";

type EducationLevel = NonNullable<ApplicationInput["educationLevel"]>;

type MissingItem = { label: string; id: string };

const selectClassName =
  "h-11 rounded-[10px] border border-input bg-card px-3.5 text-[15px] focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/25 aria-invalid:border-destructive sm:h-[42px]";

/**
 * A styled file picker (native input hidden behind a button + a filename chip),
 * matching components/submission-form.tsx — the app never shows the raw
 * "Choose File / No file chosen" control.
 */
function FileField({
  id,
  label,
  file,
  onFile,
  mobile,
  onMobile,
  mobileCtx,
}: {
  id: string;
  label: React.ReactNode;
  file: File | null;
  onFile: (f: File | null) => void;
  mobile: MobileFile | null;
  onMobile: (f: MobileFile | null) => void;
  mobileCtx: Record<string, string>;
}): React.ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0] ?? null;
          onFile(picked);
          if (picked) onMobile(null);
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() => inputRef.current?.click()}
        >
          <Paperclip className="h-4 w-4" />
          {file ? "Change file" : "Choose file"}
        </Button>
        <MobileUploadPanel
          kind="application"
          ctx={mobileCtx}
          onUploaded={(f) => {
            onMobile(f);
            onFile(null);
            if (inputRef.current) inputRef.current.value = "";
          }}
        />
        {file ? (
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="max-w-[18rem] truncate">{file.name}</span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Remove file"
              onClick={() => {
                onFile(null);
                if (inputRef.current) inputRef.current.value = "";
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </span>
        ) : mobile ? (
          <span className="flex items-center gap-2 text-sm text-success">
            <span className="max-w-[18rem] truncate">From phone: {mobile.name}</span>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label="Remove file"
              onClick={() => onMobile(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">
            PDF, doc, or image up to 50 MB.
          </span>
        )}
      </div>
    </div>
  );
}

/** Renders one questionnaire field per its FieldDef, storing into `answers`. */
function FieldInput({
  field,
  value,
  onChange,
  invalid = false,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (key: string, value: unknown) => void;
  /** Flagged by the submit-time summary; cleared on the next attempt. */
  invalid?: boolean;
}): React.ReactElement {
  const id = `field-${field.key}`;
  const ariaInvalid = invalid || undefined;

  if (field.type === "textarea") {
    return (
      <Textarea
        id={id}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(field.key, e.target.value)}
        rows={5}
        placeholder={field.placeholder}
        aria-invalid={ariaInvalid}
      />
    );
  }

  if (field.type === "yesno") {
    return (
      <div
        id={id}
        role="radiogroup"
        tabIndex={-1}
        aria-invalid={ariaInvalid}
        className="grid grid-cols-2 gap-2.5 rounded-xl outline-none focus-visible:ring-4 focus-visible:ring-primary/25 sm:max-w-sm"
      >
        {(["yes", "no"] as const).map((opt) => (
          <label
            key={opt}
            className={
              "flex min-h-[46px] cursor-pointer items-center gap-3 rounded-[10px] border px-4 text-[15px] capitalize transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-primary " +
              (value === opt
                ? "border-primary bg-primary-soft font-medium shadow-[0_0_0_1px_var(--primary)]"
                : "border-border-strong bg-card hover:bg-muted/60")
            }
          >
            <input
              type="radio"
              name={id}
              checked={value === opt}
              onChange={() => onChange(field.key, opt)}
            />
            {opt}
          </label>
        ))}
      </div>
    );
  }

  if (field.type === "checkboxes") {
    const selected = Array.isArray(value) ? (value as string[]) : [];
    return (
      <div
        id={id}
        role="group"
        tabIndex={-1}
        data-invalid={ariaInvalid}
        className="flex flex-col gap-2 rounded-md outline-none focus-visible:ring-4 focus-visible:ring-primary/25 data-invalid:ring-2 data-invalid:ring-destructive/40"
      >
        {(field.options ?? []).map((opt) => (
          <label key={opt} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={selected.includes(opt)}
              onChange={(e) => {
                const next = e.target.checked
                  ? [...selected, opt]
                  : selected.filter((o) => o !== opt);
                onChange(field.key, next);
              }}
            />
            {opt}
          </label>
        ))}
      </div>
    );
  }

  if (field.type === "select") {
    return (
      <select
        id={id}
        value={(value as string) ?? ""}
        onChange={(e) => onChange(field.key, e.target.value)}
        className={selectClassName}
        aria-invalid={ariaInvalid}
      >
        <option value="">Select…</option>
        {(field.options ?? []).map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
      </select>
    );
  }

  // text | tel | date
  return (
    <Input
      id={id}
      type={field.type}
      value={(value as string) ?? ""}
      onChange={(e) => onChange(field.key, e.target.value)}
      placeholder={field.placeholder}
      aria-invalid={ariaInvalid}
    />
  );
}

/**
 * Full seminary application questionnaire (ADR-011). Renders from
 * APPLICATION_SECTIONS so a spec change is a one-file edit. Diploma/GED
 * upload mirrors submission-form.tsx's browser→Storage flow, then
 * submitApplication is called imperatively with the assembled payload.
 */
export type ApplicationInitial = {
  firstName?: string;
  lastName?: string;
  email?: string;
  educationLevel?: EducationLevel | "";
  heardAbout?: string;
  answers?: Record<string, unknown>;
  signatureName?: string;
};

export function ApplicationForm({
  userId,
  email: initialEmail,
  preview = false,
  mode = "create",
  initial,
  capability = false,
}: {
  userId: string;
  email: string;
  /** Admin preview (ADR-019): render the real form but never submit it. */
  preview?: boolean;
  /** "amend" reopens a submitted application to edit answers in place. */
  mode?: "create" | "amend";
  initial?: ApplicationInitial;
  /** Quick-form continue (ADR-024): no session, writes go through the signed capability cookie. */
  capability?: boolean;
}): React.ReactElement {
  const amend = mode === "amend";
  const [firstName, setFirstName] = useState(initial?.firstName ?? "");
  const [lastName, setLastName] = useState(initial?.lastName ?? "");
  const [email, setEmail] = useState(initial?.email ?? initialEmail);
  const [educationLevel, setEducationLevel] = useState<EducationLevel | "">(initial?.educationLevel ?? "");
  const [heardAbout, setHeardAbout] = useState(initial?.heardAbout ?? "");
  const [answers, setAnswers] = useState<Record<string, unknown>>(initial?.answers ?? {});
  const [transcriptFile, setTranscriptFile] = useState<File | null>(null);
  // Phone-uploaded docs (ADR-013): already in Storage, so submit uses the path
  // directly instead of re-uploading a local File.
  const [transcriptMobile, setTranscriptMobile] = useState<MobileFile | null>(null);
  const [agreements, setAgreements] = useState<Record<string, boolean>>({});
  const [signatureName, setSignatureName] = useState(initial?.signatureName ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Submit-time summary: what's still required, each linked to its field.
  const [missing, setMissing] = useState<MissingItem[]>([]);
  const invalid = new Set(missing.map((m) => m.id));

  // Autosave the draft (create mode only; amend edits a submitted row and
  // preview must never write). Debounced 1.5 s after the last keystroke; the
  // first render is skipped so loading a prefilled form doesn't write it back.
  const autosave = !preview && !amend;
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "failed" | "ended">("idle");
  const firstRender = useRef(true);
  useEffect(() => {
    if (!autosave) return;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaved("saving");
    // Capability mode: keep a copy in this tab so a reload (the Facebook in-app
    // browser does this) restores it without the server ever revealing what it stored.
    if (capability) {
      try {
        sessionStorage.setItem(CAP_STORE, JSON.stringify({ firstName, lastName, email, educationLevel, heardAbout, signatureName, answers }));
      } catch { /* storage unavailable */ }
    }
    const t = setTimeout(() => {
      void (capability ? saveApplicationDraftByCapability : saveApplicationDraft)({
        firstName,
        lastName,
        email,
        educationLevel: educationLevel || undefined,
        heardAbout: heardAbout || undefined,
        signatureName,
        answers,
      }).then((r) => setSaved(r.ok ? "saved" : "ended" in r && r.ended ? "ended" : "failed"), () => setSaved("failed"));
    }, 1500);
    return () => clearTimeout(t);
    // Every field the draft stores; files and agreements are submit-only.
  }, [autosave, capability, firstName, lastName, email, educationLevel, heardAbout, signatureName, answers]);

  useEffect(() => {
    if (!capability) return;
    try {
      const r = JSON.parse(sessionStorage.getItem(CAP_STORE) ?? "null");
      if (!r) return;
      /* eslint-disable react-hooks/set-state-in-effect -- one-time restore from sessionStorage after hydration (reading it during render would mismatch SSR) */
      if (r.firstName) setFirstName(r.firstName);
      if (r.lastName) setLastName(r.lastName);
      if (r.email) setEmail(r.email);
      if (r.educationLevel) setEducationLevel(r.educationLevel);
      if (r.heardAbout) setHeardAbout(r.heardAbout);
      if (r.signatureName) setSignatureName(r.signatureName);
      if (r.answers) setAnswers((prev) => ({ ...prev, ...r.answers }));
      /* eslint-enable react-hooks/set-state-in-effect */
    } catch { /* ignore a bad copy */ }
  }, [capability]);

  function updateAnswer(key: string, value: unknown): void {
    setAnswers((prev) => ({ ...prev, [key]: value }));
  }

  function toggleAgreement(key: string, checked: boolean): void {
    setAgreements((prev) => ({ ...prev, [key]: checked }));
  }

  /** Anything required that isn't filled in yet, with the id of its control. */
  function findMissing(): MissingItem[] {
    const missing: MissingItem[] = [];
    if (!firstName.trim()) missing.push({ label: "First name", id: "firstName" });
    if (!lastName.trim()) missing.push({ label: "Last name", id: "lastName" });
    if (!email.trim()) missing.push({ label: "Email", id: "email" });

    // Required questionnaire fields come from the shared rule in
    // lib/applications-fields.ts; the server re-checks it.
    for (const field of missingRequiredAnswers(answers)) {
      missing.push({ label: field.label, id: `field-${field.key}` });
    }
    for (const agreement of APPLICATION_AGREEMENTS) {
      if (!agreements[agreement.key]) {
        missing.push({
          label: `Agreement: ${agreement.label}`,
          id: `agreement-${agreement.key}`,
        });
      }
    }
    if (!agreements[TUITION_TERMS.key]) {
      missing.push({
        label: "Tuition terms acknowledgment",
        id: `agreement-${TUITION_TERMS.key}`,
      });
    }
    if (!signatureName.trim()) {
      missing.push({ label: "E-signature", id: "signatureName" });
    }

    return missing;
  }

  function focusField(id: string): void {
    document.getElementById(id)?.focus();
  }

  async function handleSubmit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setError(null);
    setMissing([]);
    // Admin preview — an admin looking at the applicant view must never be
    // able to file an application against their own account.
    if (preview) {
      setError("Preview mode — this form can't be submitted.");
      return;
    }

    const stillMissing = findMissing();
    if (stillMissing.length > 0) {
      setMissing(stillMissing);
      // Land on the first thing to fix; the summary above the button lists
      // the rest and links to each.
      requestAnimationFrame(() => focusField(stillMissing[0].id));
      return;
    }
    if (transcriptFile && transcriptFile.size > MAX_BYTES) {
      setError("Transcript file is larger than 50 MB");
      return;
    }

    if (capability && (transcriptFile || transcriptMobile)) {
      setError("Uploading a document needs the sign-in link we emailed you. You can submit now and upload it later.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();

      // Resolve a doc to a Storage path: a phone-uploaded file is already there
      // (use its path); a locally-picked File is uploaded now.
      const resolveDoc = async (
        local: File | null,
        fromPhone: MobileFile | null
      ): Promise<string | { error: string }> => {
        if (fromPhone) return fromPhone.path;
        if (!local) return { error: "No file selected." };
        const path = applicationDocPath(userId, local.name);
        const { error: upErr } = await supabase.storage
          .from(STORAGE_BUCKET)
          .upload(path, local, { contentType: local.type || undefined });
        if (upErr) {
          console.error("application document upload failed", upErr);
          return { error: "Upload failed. Please try again." };
        }
        return path;
      };

      // Deferrable — an applicant without their diploma to hand still submits;
      // the server sends the follow-up. Only a genuine upload FAILURE stops us.

      const finalAnswers: Record<string, unknown> = {
        ...answers,
        firstName,
        lastName,
      };

      if (transcriptFile || transcriptMobile) {
        const transcript = await resolveDoc(transcriptFile, transcriptMobile);
        if (typeof transcript !== "string") {
          setError(transcript.error);
          return;
        }
        finalAnswers.transcriptPath = transcript;
      }

      const submit = amend ? amendApplication : capability ? submitApplicationByCapability : submitApplication;
      const result = await submit({
        fullName: `${firstName.trim()} ${lastName.trim()}`,
        email,
        educationLevel: educationLevel || undefined,
        heardAbout: (heardAbout || undefined) as ApplicationInput["heardAbout"],
        signatureName,
        agreements: {
          commitment: true,
          statementOfFaith: true,
          certify: true,
          admissionsDecision: true,
          noGuarantee: true,
          tuitionTerms: true,
        },
        answers: finalAnswers,
      });
      if (result?.error) {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-8"
      // Microsoft Clarity: never record what applicants type (PII, testimony).
      data-clarity-mask="True"
    >
      <p className="text-sm text-muted-foreground">
        {amend
          ? "Update anything you'd like below, then save. Your student access isn't affected — admissions will simply see the updated application."
          : "Required to apply: your name, email, date of birth, address, mobile phone, how you want to enroll, the agreements and your signature. Everything else is optional and helps admissions get to know you. No diploma is required."}
      </p>

      <Card>
        <CardHeader>
          <CardTitle>Identity</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="firstName" required>
              First Name
            </Label>
            <Input
              id="firstName"
              aria-invalid={invalid.has("firstName") || undefined}
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="lastName" required>
              Last Name
            </Label>
            <Input
              id="lastName"
              aria-invalid={invalid.has("lastName") || undefined}
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="email" required>
              Email
            </Label>
            <Input
              id="email"
              aria-invalid={invalid.has("email") || undefined}
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="educationLevel">
              Highest Education Level
            </Label>
            <select
              id="educationLevel"
              aria-invalid={invalid.has("educationLevel") || undefined}
              value={educationLevel}
              onChange={(e) => setEducationLevel(e.target.value as EducationLevel)}
              className={selectClassName}
            >
              <option value="">Select… (optional)</option>
              {Object.entries(EDUCATION_LEVEL_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="heardAbout">How did you hear about us?</Label>
            <select
              id="heardAbout"
              value={heardAbout}
              onChange={(e) => setHeardAbout(e.target.value)}
              className={selectClassName}
            >
              <option value="">Select… (optional)</option>
              {Object.entries(HEARD_ABOUT_LABELS).filter(([value]) => !RETIRED_HEARD_ABOUT.has(value)).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {APPLICATION_SECTIONS.map((section) => (
        <Card key={section.id}>
          <CardHeader>
            <CardTitle>{section.title}</CardTitle>
            {section.description && (
              <CardDescription>{section.description}</CardDescription>
            )}
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {section.fields.map((field) => (
              <div key={field.key} className="flex flex-col gap-1.5">
                <Label htmlFor={`field-${field.key}`} required={field.required}>
                  {field.label}
                  {field.optional && (
                    <span className="ml-1 font-normal text-muted-foreground">
                      (optional)
                    </span>
                  )}
                </Label>
                {field.help && (
                  <p className="text-xs text-muted-foreground">{field.help}</p>
                )}
                <FieldInput
                  field={field}
                  value={answers[field.key]}
                  onChange={updateAnswer}
                  invalid={invalid.has(`field-${field.key}`)}
                />
              </div>
            ))}
          </CardContent>
        </Card>
      ))}

      <Card>
        <CardHeader>
          <CardTitle>Documents</CardTitle>
          <CardDescription>
            Optional. If you have a transcript from earlier study, you can add it
            (PDF, doc, or image up to 50 MB). Nothing here is required to apply.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <FileField
            id="transcript"
            label={
              <>
                Transcript{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </>
            }
            file={transcriptFile}
            onFile={setTranscriptFile}
            mobile={transcriptMobile}
            onMobile={setTranscriptMobile}
            mobileCtx={{ field: "transcript" }}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Agreements</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
            {READING_ADVISORY}
          </p>
          {APPLICATION_AGREEMENTS.map((agreement) => (
            <div key={agreement.key} className="flex flex-col gap-1">
              <label className="flex items-start gap-2 text-sm">
                <input
                  id={`agreement-${agreement.key}`}
                  type="checkbox"
                  className="mt-1"
                  aria-invalid={invalid.has(`agreement-${agreement.key}`) || undefined}
                  checked={agreements[agreement.key] ?? false}
                  onChange={(e) =>
                    toggleAgreement(agreement.key, e.target.checked)
                  }
                />
                {agreement.label}
              </label>
              {"link" in agreement && agreement.link && (
                // Outside the <label>: a link nested in a label swallows the
                // click into the checkbox instead of navigating.
                <a
                  href={agreement.link.href}
                  target="_blank"
                  rel="noreferrer"
                  className="ml-6 text-sm text-primary underline"
                >
                  {agreement.link.text}
                </a>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{TUITION_TERMS.heading}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-sm text-muted-foreground">{TUITION_TERMS.body}</p>
          <label className="flex items-start gap-2 text-sm">
            <input
              id={`agreement-${TUITION_TERMS.key}`}
              type="checkbox"
              className="mt-1"
              aria-invalid={invalid.has(`agreement-${TUITION_TERMS.key}`) || undefined}
              checked={agreements[TUITION_TERMS.key] ?? false}
              onChange={(e) =>
                toggleAgreement(TUITION_TERMS.key, e.target.checked)
              }
            />
            {TUITION_TERMS.label}
          </label>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Signature</CardTitle>
          <CardDescription>
            Type your full name to sign this application.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <Label htmlFor="signatureName" required>
              Type your full name to sign
            </Label>
            <Input
              id="signatureName"
              aria-invalid={invalid.has("signatureName") || undefined}
              value={signatureName}
              onChange={(e) => setSignatureName(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="signatureDate">Date</Label>
            <Input
              id="signatureDate"
              value={formatDate(new Date().toISOString())}
              readOnly
              disabled
              className="sm:w-40"
            />
          </div>
        </CardContent>
      </Card>

      {missing.length > 0 && (
        <FormError
          id="apply-missing"
          message={`Please complete ${missing.length} required ${
            missing.length === 1 ? "item" : "items"
          } before submitting:`}
        >
          <ul className="mt-1.5 list-disc pl-5">
            {missing.map((m) => (
              <li key={m.id}>
                <a
                  href={`#${m.id}`}
                  className="underline underline-offset-2"
                  onClick={(e) => {
                    e.preventDefault();
                    focusField(m.id);
                  }}
                >
                  {m.label}
                </a>
              </li>
            ))}
          </ul>
        </FormError>
      )}
      {error && <FormError id="apply-error" message={error} focus />}

      <p className="text-xs text-muted-foreground">
        How we handle your information is explained in our{" "}
        <a href="/privacy" target="_blank" rel="noopener" className="underline underline-offset-4">
          privacy page
        </a>
        .
      </p>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Button
          type="submit"
          disabled={busy || preview}
          size="touch"
          className="w-full sm:w-auto"
          aria-busy={busy || undefined}
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          {amend ? "Save changes" : "Submit application"}
        </Button>
        {autosave && saved !== "idle" ? (
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {saved === "saving"
              ? "Saving your progress…"
              : saved === "saved"
                ? "Progress saved — you can come back any time."
                : saved === "ended"
                  ? CAPABILITY_ENDED_MESSAGE
                  : "Couldn't save your progress. Check your connection."}
          </p>
        ) : null}
      </div>
    </form>
  );
}
