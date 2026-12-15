"use server";

/**
 * Seminary applications (ADR-011). Prospective students sign in via magic-link
 * (authenticated-but-pending), fill the form, and submit; admissions (ALL
 * STAFF since migration 027 — product decision 2026-08-13) review and decide. Accept
 * flips profiles.status -> approved via the decide_application RPC (a plain
 * profiles UPDATE would trip protect_profile_fields for instructors).
 *
 * Gating:
 *   - startApplication: public (anon) — sends the magic link.
 *   - submitApplication: signed-in (pending OK) — getUser, NOT requireApproved.
 *   - setApplicationStatus / requestApplicationDocuments / deleteApplication:
 *     requireStaff.
 * RLS in migrations 017 + 027 is the real enforcement; these gates fail fast.
 */

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { SITE_URL, sendMetaEvent } from "@/lib/meta-capi";
import { leadEventId, startEventId } from "@/lib/meta-capi-payload";
import { z } from "zod";
import { CAPABILITY_ENDED_MESSAGE } from "@/lib/apply-capability-copy";
import {
  CAPABILITY_COOKIE,
  CAPABILITY_COOKIE_OPTIONS,
  signCapability,
  verifyCapability,
} from "@/lib/apply-capability";
import { createClient } from "@/lib/supabase/server";
import { getTenant } from "@/lib/tenant";
import { createServiceClient, serviceConfigured } from "@/lib/supabase/service";
import { staffNotifyEmails } from "@/lib/staff-notify";
import { requireStaff } from "@/lib/auth";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import type { FormState } from "@/lib/actions/auth";
import type { Database } from "@/lib/supabase/types";
import {
  sendApplicationReceived,
  sendApplicationAccepted,
  sendApplicationRejected,
  sendNewApplicationToAdmins,
  sendPaymentLink,
  sendDocumentsNeeded,
  sendFinishApplication,
  sendNewLeadToAdmins,
} from "@/lib/email";
import { applySignInUrl } from "@/lib/apply-link";
import { HEARD_ABOUT_VALUES, missingRequiredDocuments, requiredAnswersError } from "@/lib/applications-fields";
import { SOURCE_COOKIE, parseSourceCookie } from "@/lib/tracked-links";

const EDUCATION_LEVELS = [
  "high_school",
  "ged",
  "associate",
  "bachelor",
  "master",
  "doctorate",
] as const;

// ── startApplication ─────────────────────────────────────────────────────────
// Public. Sends a passwordless magic link; the type-agnostic /auth/confirm
// callback establishes the session and lands the applicant back on /apply.
// Metadata rides along so handle_new_user() mints the pending profile. Always
// reports success (no user enumeration), mirroring requestPasswordReset.

const startSchema = z.object({
  email: z.email("Please enter a valid email"),
});

export async function startApplication(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = startSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const tenant = await getTenant();
  // Shared project's site URL belongs to another app — send them back here.
  const origin = (await headers()).get("origin") ?? "";
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: {
      // app_source gates the shared-project profile trigger — required.
      data: {
        app_source: "lectern",
        ...(tenant ? { tenant_slug: tenant.slug } : {}),
      },
      emailRedirectTo: `${origin}/auth/confirm?next=/apply`,
    },
  });
  // Surface only genuine config/transport errors; never confirm/deny the email.
  // A rate limit (429) says nothing about whether the address has an account,
  // so tell the visitor instead of showing a false "check your email".
  if (error?.status === 429) {
    return { error: "Too many requests right now. Please wait a minute and try again." };
  }
  if (error && error.status && error.status >= 500) {
    return { error: "Couldn't send the link right now — please try again." };
  }
  // Mid-funnel signal for Meta (the Lead event alone is too sparse to optimize
  // on at this budget). Only on a successful send; redirect() throws, so fire first.
  if (!error) {
    await sendMetaEvent({
      eventName: "ApplicationStarted",
      eventId: startEventId(parsed.data.email),
      eventSourceUrl: `${SITE_URL}/apply`,
      email: parsed.data.email,
    });
  }
  redirect("/apply?sent=1");
}

// ── quickStartApplication ────────────────────────────────────────────────────
// Public. The ad landing (product decision, 2026-11-11: ~100 ad clicks, zero starts — the
// email-then-magic-link wall loses everyone inside the Facebook in-app browser).
// Name/email/phone/start term are saved as a DRAFT application straight away so
// admissions has the lead even if the visitor never finishes.
//
// SECURITY (audit 2026-11-29 H1/M1/M2; ADR-024): this form NEVER creates a session.
// Typing an email proves nothing about owning it, so the visitor gets no access to
// any account or to anything that belongs to the email's real owner. Writes happen
// only for a brand-new account (createUser succeeded, so there is no application
// to clobber); an email that already has an account is not touched at all, it just
// gets the usual sign-in link.
//
// The one thing a visitor DOES get is a short-lived httpOnly signed capability
// (lib/apply-capability.ts) to keep editing and submit that one fresh draft, so the
// ad funnel does not die at "check your inbox" (82% of sessions are in the Facebook
// in-app browser, where the emailed link opens in another app). An email that
// already has an account gets NO capability and no form: it is sent to a plain
// "we emailed you a link" screen (product decision, 2026-12-03, ADR-024 update: this reveals
// that the email has an account, accepted because silently discarding a whole typed
// application was judged worse; the rate limits below are the bound on enumeration).
// The sign-in email goes out in every case. Per-IP and per-email rate limits guard
// the whole thing.

// Rolling starts (ADR-021): a rough intent, not a fixed term. Unknown values fall back to "unsure".
const START_TERMS = ["asap", "next-month", "unsure"] as const;

const quickSchema = z.object({
  firstName: z.string().trim().min(1, "Please enter your first name").max(80),
  lastName: z.string().trim().min(1, "Please enter your last name").max(80),
  email: z.email("Please enter a valid email"),
  phone: z
    .string()
    .trim()
    .max(40)
    // Optional. Blank is
    // fine; anything typed must still be a full number. The full application
    // requires a phone again (PR #51), so a blank here is asked for there.
    .refine(
      (v) => v === "" || v.replace(/\D/g, "").length >= 10,
      "Please enter a full phone number, or leave it blank"
    ),
  startTerm: z.enum(START_TERMS).catch("unsure"),
});

const QUICK_START_LIMITS = {
  perIp: { limit: 10, windowSeconds: 3600 },
  perEmail: { limit: 3, windowSeconds: 3600 },
  // Flood backstop for distributed senders (real traffic is ~100 clicks/day).
  perTenant: { limit: 300, windowSeconds: 3600 },
} as const;

const QUICK_SAVE_ERROR = "Couldn't save that right now — please try again, or email seminary@example.test.";

export async function quickStartApplication(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  // Honeypot: real people never see or fill this field. Pretend it worked.
  if (String(formData.get("website") ?? "").trim()) redirect("/apply?started=1");

  const parsed = quickSchema.safeParse({
    firstName: formData.get("firstName"),
    lastName: formData.get("lastName"),
    email: formData.get("email"),
    phone: formData.get("phone") ?? "",
    startTerm: formData.get("startTerm"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { firstName, lastName, phone, startTerm } = parsed.data;
  // Sending the start-application form is the agreement to be contacted (the form says so
  // under the button), so every quick start is stamped and eligible for the follow-up emails.
  const contactConsent = true;
  const email = parsed.data.email.trim().toLowerCase();
  const fullName = `${firstName} ${lastName}`;

  const tenant = await getTenant();
  if (!serviceConfigured() || !tenant) return { error: QUICK_SAVE_ERROR };

  const hdrs = await headers();
  const ip = clientIp(hdrs);
  const ipOk = await rateLimit(`quick:ip:${tenant.id}:${ip}`, QUICK_START_LIMITS.perIp, { failClosed: true });
  const emailOk = ipOk && (await rateLimit(`quick:email:${tenant.id}:${email}`, QUICK_START_LIMITS.perEmail, { failClosed: true }));
  const tenantOk = emailOk && (await rateLimit(`quick:tenant:${tenant.id}`, QUICK_START_LIMITS.perTenant, { failClosed: true }));
  if (!ipOk || !emailOk || !tenantOk) {
    return { error: "Too many attempts. Please wait a while and try again, or email seminary@example.test." };
  }

  const svc = createServiceClient();

  // New only when createUser succeeds. "Already registered" means an account exists
  // and it is left strictly alone; any OTHER failure must not look like success, or
  // the lead is silently lost. The account is created unconfirmed: nobody holds a
  // session on it until the email owner opens the link below.
  const { data: createdUser, error: createErr } = await svc.auth.admin.createUser({
    email,
    email_confirm: false,
    user_metadata: { app_source: "lectern", tenant_slug: tenant.slug },
  });
  const newUserId = !createErr ? createdUser?.user?.id : undefined;
  const alreadyExists =
    Boolean(createErr) &&
    (createErr?.code === "email_exists" || /already (been )?registered/i.test(createErr?.message ?? ""));
  if (!newUserId && !alreadyExists) {
    console.error("[applications] quick start: createUser failed", createErr?.status, createErr?.code, createErr?.message);
    return { error: QUICK_SAVE_ERROR };
  }

  const source = parseSourceCookie((await cookies()).get(SOURCE_COOKIE)?.value);
  let applicationId: string | null = null;

  if (newUserId) {
    const quickStartAt = new Date().toISOString();
    const quick = { firstName, lastName, phone, startTerm, quickStartAt, ...(contactConsent ? { contactConsentAt: quickStartAt } : {}) };
    const { data: created, error: insErr } = await svc
      .from("applications")
      .insert({
        user_id: newUserId,
        tenant_id: tenant.id,
        status: "draft",
        full_name: fullName,
        email,
        ...(source ? { source } : {}),
        answers: quick as Database["lectern"]["Tables"]["applications"]["Insert"]["answers"],
      })
      .select("id")
      .single();
    if (insErr || !created) {
      console.error("[applications] quick start: insert failed", insErr?.message);
      return { error: QUICK_SAVE_ERROR };
    }
    applicationId = created.id;
    await svc.from("profiles").update({ full_name: fullName }).eq("id", newUserId).is("full_name", null);

    await sendMetaEvent({
      eventName: "ApplicationStarted",
      eventId: startEventId(email),
      eventSourceUrl: `${SITE_URL}/apply`,
      email,
      externalId: newUserId,
    });
  }

  // Staff are told about every submission (an existing account's application is not
  // written to, but a returning applicant is still a lead worth a call).
  try {
    await sendNewLeadToAdmins(
      await staffNotifyEmails(svc, tenant),
      { name: fullName, email, phone, startTerm, source, applicationId }
    );
  } catch (err) {
    console.error("[applications] quick start notify failed:", err);
  }

  // Sign-in link, emailed to the address owner (new and existing accounts alike).
  // lib/apply-link.ts explains why it is a token_hash link built here.
  try {
    await sendFinishApplication(email, firstName, await applySignInUrl(svc, email, tenant.slug));
  } catch (err) {
    console.error("[applications] quick start: sign-in email failed:", err);
  }

  // Existing account: no capability, no form. Just the "we emailed you a link" screen.
  if (!applicationId) {
    revalidatePath("/admin/applications");
    redirect("/apply?started=1&existing=1");
  }

  // Capability for THIS browser (ADR-024), only for the draft this request just created.
  try {
    (await cookies()).set(
      CAPABILITY_COOKIE,
      signCapability({ a: applicationId, t: tenant.id, f: firstName, l: lastName, e: email, p: phone }),
      CAPABILITY_COOKIE_OPTIONS
    );
  } catch (err) {
    // No capability is not fatal: the visitor falls back to the emailed link.
    console.error("[applications] quick start: capability cookie failed:", err);
  }

  revalidatePath("/admin/applications");
  redirect("/apply?started=1");
}

// ── submitApplication ────────────────────────────────────────────────────────
// Signed-in (pending) applicant submits the whole form atomically. The diploma
// file is uploaded browser→Storage first (applicationDocPath); we only receive
// + re-validate its path here. Typed columns get the fields admissions queries;
// everything else lands in the `answers` JSONB blob (spec not frozen).

const agreementsSchema = z.object({
  commitment: z.literal(true, { message: "Please confirm the time commitment" }),
  statementOfFaith: z.literal(true, {
    message: "Please confirm you can study within the Statement of Faith",
  }),
  certify: z.literal(true, {
    message: "Please certify your information is true and complete",
  }),
  admissionsDecision: z.literal(true, {
    message: "Please acknowledge the admissions process",
  }),
  noGuarantee: z.literal(true, {
    message: "Please acknowledge that applying does not guarantee admission",
  }),
  tuitionTerms: z.literal(true, {
    message: "Please acknowledge the tuition terms",
  }),
  // LEGACY (before 2026-12-08): no longer asked. Kept optional so an old tick survives a save.
  registrationFee: z.literal(true).optional(),
});

const submitSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name"),
  email: z.email("Please enter a valid email"),
  // Optional. An empty select
  // arrives as "" and is stored as NULL (the column is nullable).
  educationLevel: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(EDUCATION_LEVELS).optional()
  ),
  // Deferrable (see DEFERRABLE_DOCS): an applicant at an open house cannot
  // produce a diploma from their phone, and we would rather have the
  // application. Absence gates ENROLLMENT, not submission, and triggers the
  // automatic follow-up below.
  diplomaPath: z.string().optional(),
  // "How did you hear about us?" — optional; empty select arrives as "".
  heardAbout: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(HEARD_ABOUT_VALUES).optional()
  ),
  signatureName: z.string().trim().min(2, "Please type your full name to sign"),
  agreements: agreementsSchema,
  // The churn-prone questionnaire (testimony, essay, ministry calling, church
  // info, character Q&A, emergency contact, extra uploads). Stored whole;
  // every field in it is optional. Old applications may
  // still hold reference answers; they are kept as-is.
  answers: z.record(z.string(), z.unknown()),
});

export type ApplicationInput = z.infer<typeof submitSchema>;

// ── saveApplicationDraft ─────────────────────────────────────────────────────
// Autosave for the long form. Clarity, 2026-11-11: the first ad lead typed in
// the questionnaire for three minutes inside the Facebook in-app browser, the
// page reloaded, and nothing had been saved — there was no draft write before
// Submit. Debounced from the client; writes the owner's draft row only (RLS
// applications_update_owner) and never changes status.

const draftSchema = z.object({
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  email: z.string().trim().max(254).optional(),
  educationLevel: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(EDUCATION_LEVELS).optional()
  ),
  // Loose string from the client; coerced to the enum (or dropped) server-side.
  heardAbout: z.preprocess(
    (v) => (typeof v === "string" && (HEARD_ABOUT_VALUES as readonly string[]).includes(v) ? v : undefined),
    z.enum(HEARD_ABOUT_VALUES).optional()
  ),
  signatureName: z.string().trim().max(120).optional(),
  answers: z.record(z.string(), z.unknown()),
});

export type ApplicationDraftInput = z.input<typeof draftSchema>;

export async function saveApplicationDraft(
  input: ApplicationDraftInput
): Promise<{ ok: boolean }> {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { ok: false };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };

  const { data: existing } = await supabase
    .from("applications")
    .select("id, status, answers")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (existing && existing.status !== "draft") return { ok: false };

  let appId = existing?.id;
  if (!appId) {
    const { data: created, error: insertErr } = await supabase
      .from("applications")
      .insert({ user_id: user.id, status: "draft" })
      .select("id")
      .single();
    if (insertErr || !created) return { ok: false };
    appId = created.id;
  }

  const d = parsed.data;
  const prior = (existing?.answers ?? {}) as Record<string, unknown>;
  // Quick-form fields (phone, startTerm, quickStartAt) ride along from `prior`.
  // Agreements and the signature object are only ever written by Submit.
  const answers: Record<string, unknown> = {
    ...prior,
    ...d.answers,
    ...(d.firstName !== undefined ? { firstName: d.firstName } : {}),
    ...(d.lastName !== undefined ? { lastName: d.lastName } : {}),
    ...(d.signatureName !== undefined ? { signatureName: d.signatureName } : {}),
    draftSavedAt: new Date().toISOString(),
  };
  const fullName = [d.firstName, d.lastName].filter(Boolean).join(" ").trim();

  const { error } = await supabase
    .from("applications")
    .update({
      ...(fullName ? { full_name: fullName } : {}),
      ...(d.email ? { email: d.email } : {}),
      ...(d.educationLevel ? { education_level: d.educationLevel } : {}),
      ...(d.heardAbout !== undefined ? { heard_about: d.heardAbout } : {}),
      answers: answers as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
    })
    .eq("id", appId);
  return { ok: !error };
}

export async function submitApplication(
  input: ApplicationInput
): Promise<FormState> {
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const requiredErr = requiredAnswersError(parsed.data.answers);
  if (requiredErr) return { error: requiredErr };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // When a diploma IS supplied it must live under THIS applicant's storage
  // prefix — never trust a path from the client that points elsewhere.
  if (
    parsed.data.diplomaPath &&
    !parsed.data.diplomaPath.startsWith(`applications/${user.id}/`)
  ) {
    return { error: "Invalid document upload — please re-upload your diploma." };
  }

  // One active application per profile (enforced by a unique partial index).
  // Scoped to the caller explicitly. RLS lets staff SELECT every application,
  // so unscoped this read someone else's row — and with more than one match
  // maybeSingle() errors, leaving `existing` null and the guard passing.
  const { data: existing } = await supabase
    .from("applications")
    .select("id, status")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (existing && existing.status !== "draft") {
    return { error: "You've already submitted an application." };
  }

  const source = parseSourceCookie((await cookies()).get(SOURCE_COOKIE)?.value);

  const answers: Record<string, unknown> = {
    ...parsed.data.answers,
    ...(parsed.data.diplomaPath
      ? { diplomaPath: parsed.data.diplomaPath }
      : {}),
    agreements: parsed.data.agreements,
    signature: { name: parsed.data.signatureName },
  };
  const outstanding = missingRequiredDocuments(answers);

  // Insert as draft (RLS allows only status='draft' on INSERT), then finalize
  // to 'submitted' (owner UPDATE draft->submitted). Reuse an existing draft.
  let appId = existing?.id;
  if (!appId) {
    const { data: created, error: insertErr } = await supabase
      .from("applications")
      .insert({ user_id: user.id, status: "draft" })
      .select("id")
      .single();
    if (insertErr || !created) {
      return { error: "Couldn't start your application — please try again." };
    }
    appId = created.id;
  }

  const { error: updateErr } = await supabase
    .from("applications")
    .update({
      full_name: parsed.data.fullName,
      email: parsed.data.email,
      education_level: parsed.data.educationLevel ?? null,
      heard_about: parsed.data.heardAbout ?? null,
      // First-touch ad attribution (migration 040): read server-side from the
      // httpOnly ign_src cookie and re-validated — never trusted from the client.
      // Only written when present, so a resubmitted draft keeps an earlier source.
      ...(source ? { source } : {}),
      // `answers` is the ADR-011 JSONB blob — validated as an open record by
      // zod, so it needs the cast to the generated Json type.
      answers: answers as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
      status: "submitted",
      submitted_at: new Date().toISOString(),
    })
    .eq("id", appId);
  if (updateErr) {
    return { error: "Couldn't submit your application — please try again." };
  }

  // Backfill the profile name (magic-link signup leaves it empty).
  await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName })
    .eq("id", user.id);

  const eventId = await notifySubmitted({
    appId,
    userId: user.id,
    fullName: parsed.data.fullName,
    email: parsed.data.email,
    outstanding,
  });

  revalidatePath("/apply");
  revalidatePath("/admin/applications");
  redirect(`/apply?submitted=1&eid=${eventId}`);
}

/**
 * Post-submit side effects shared by submitApplication and the capability submit:
 * applicant + admissions email (ADR-014, best-effort) and the server-side Lead for
 * Meta CAPI. Returns the Lead event id (the browser Pixel dedupes on it via ?eid=).
 */
async function notifySubmitted(a: {
  appId: string;
  userId: string;
  fullName: string;
  email: string;
  outstanding: ReturnType<typeof missingRequiredDocuments>;
}): Promise<string> {
  try {
    // An incomplete application gets the chase email INSTEAD of the generic
    // "we received it" — two emails at once reads as a system glitch, and the
    // chase already confirms receipt.
    if (a.outstanding.length > 0) {
      await sendDocumentsNeeded(a.email, a.fullName, a.outstanding.map((doc) => doc.label));
    } else {
      await sendApplicationReceived(a.email, a.fullName);
    }
    // Service role bypasses RLS: scope the staff list to the applicant's tenant explicitly,
    // or tenant B's applicants would be mailed to tenant A's admins.
    const notifyTenant = await getTenant();
    if (serviceConfigured() && notifyTenant) {
      const svc = createServiceClient();
      const adminEmails = await staffNotifyEmails(svc, notifyTenant);
      await sendNewApplicationToAdmins(adminEmails, {
        name: a.fullName,
        email: a.email,
        applicationId: a.appId,
      });
    }
  } catch (err) {
    console.error("[applications] submit notify failed:", err);
  }

  // Server-side Lead for Meta CAPI. Never blocks.
  const eventId = leadEventId(a.appId);
  await sendMetaEvent({
    eventName: "Lead",
    eventId,
    eventSourceUrl: `${SITE_URL}/apply`,
    email: a.email,
    externalId: a.userId,
  });
  return eventId;
}

// ── Capability-checked draft actions (ADR-024) ───────────────────────────────
// The visitor who just ran the quick form holds an httpOnly signed capability, not
// a session. These two actions are the ONLY things it opens: edit and submit the
// one draft it names. They use the service role (RLS stays untouched and strict),
// so every guard is here and explicit:
//   signature + expiry -> same tenant -> row by id AND tenant_id, still a draft,
//   not deleted -> owning account's email still unconfirmed and never signed in.
// A capability that is no longer writable (expired, owner signed in, no longer a
// draft, deleted, other tenant, tampered) answers with an explicit "ended" state;
// we never report "saved" when nothing was written. Stored data is never returned.

const CAP_LIMITS = {
  save: { limit: 600, windowSeconds: 3600 },
  submit: { limit: 10, windowSeconds: 3600 },
} as const;

type CapTarget = { id: string; userId: string; email: string; answers: Record<string, unknown> };

/** Cookie -> verified payload for this tenant, or why not. Never touches the DB. */
async function readCapability(): Promise<
  | { ok: true; appId: string; tenantId: string }
  | { ok: false; reason: "missing" | "invalid" | "expired" | "tenant" }
> {
  const tenant = await getTenant();
  const check = verifyCapability((await cookies()).get(CAPABILITY_COOKIE)?.value);
  if (!check.ok) return check;
  if (!tenant || check.payload.t !== tenant.id) return { ok: false, reason: "tenant" };
  return { ok: true, appId: check.payload.a, tenantId: tenant.id };
}

/** The draft the capability may write, or null (no such row / not a draft / owner confirmed / other tenant). */
async function capabilityTarget(appId: string, tenantId: string): Promise<CapTarget | null> {
  const svc = createServiceClient();
  const { data: app } = await svc
    .from("applications")
    .select("id, user_id, email, answers, status")
    .eq("id", appId)
    .eq("tenant_id", tenantId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!app || app.status !== "draft") return null;
  // The capability dies the moment the real owner proves the mailbox (opens the
  // emailed link) or anyone signs in on the account.
  const { data: au, error } = await svc.auth.admin.getUserById(app.user_id);
  const u = au?.user;
  if (error || !u || u.email_confirmed_at || u.confirmed_at || u.last_sign_in_at) return null;
  return {
    id: app.id,
    userId: app.user_id,
    email: app.email ?? u.email ?? "",
    answers: (app.answers ?? {}) as Record<string, unknown>,
  };
}

export async function saveApplicationDraftByCapability(
  input: ApplicationDraftInput
): Promise<{ ok: boolean; ended?: boolean }> {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success || !serviceConfigured()) return { ok: false };
  const cap = await readCapability();
  if (!cap.ok) return { ok: false, ended: true };
  if (!(await rateLimit(`apply:cap:save:${cap.appId}`, CAP_LIMITS.save, { failClosed: true }))) return { ok: false };

  const target = await capabilityTarget(cap.appId, cap.tenantId);
  if (!target) return { ok: false, ended: true };

  const d = parsed.data;
  // Quick-form fields ride along from the stored answers. Email is NOT editable
  // here: the application stays tied to the address the sign-in link goes to.
  const answers: Record<string, unknown> = {
    ...target.answers,
    ...d.answers,
    ...(d.firstName !== undefined ? { firstName: d.firstName } : {}),
    ...(d.lastName !== undefined ? { lastName: d.lastName } : {}),
    ...(d.signatureName !== undefined ? { signatureName: d.signatureName } : {}),
    draftSavedAt: new Date().toISOString(),
  };
  const fullName = [d.firstName, d.lastName].filter(Boolean).join(" ").trim();
  const svc = createServiceClient();
  const { error } = await svc
    .from("applications")
    .update({
      ...(fullName ? { full_name: fullName } : {}),
      ...(d.educationLevel ? { education_level: d.educationLevel } : {}),
      ...(d.heardAbout !== undefined ? { heard_about: d.heardAbout } : {}),
      answers: answers as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
    })
    .eq("id", target.id)
    .eq("tenant_id", cap.tenantId)
    .eq("status", "draft");
  return { ok: !error };
}

export async function submitApplicationByCapability(input: ApplicationInput): Promise<FormState> {
  // Same rules as submitApplication: zod, then the shared required-answers rule.
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const requiredErr = requiredAnswersError(parsed.data.answers);
  if (requiredErr) return { error: requiredErr };
  if (!serviceConfigured()) return { error: QUICK_SAVE_ERROR };
  const cap = await readCapability();
  if (!cap.ok) return { error: CAPABILITY_ENDED_MESSAGE };
  if (parsed.data.diplomaPath) {
    // Uploads go browser -> Storage under a session, which this visitor does not have.
    return { error: "Uploading a document needs the sign-in link we emailed you. You can submit now and upload it later." };
  }
  if (!(await rateLimit(`apply:cap:submit:${cap.appId}`, CAP_LIMITS.submit, { failClosed: true }))) {
    return { error: "Too many attempts. Please wait a while and try again, or email seminary@example.test." };
  }

  const target = await capabilityTarget(cap.appId, cap.tenantId);
  if (!target) return { error: CAPABILITY_ENDED_MESSAGE };

  const source = parseSourceCookie((await cookies()).get(SOURCE_COOKIE)?.value);
  const answers: Record<string, unknown> = {
    ...target.answers,
    ...parsed.data.answers,
    agreements: parsed.data.agreements,
    signature: { name: parsed.data.signatureName },
  };
  const outstanding = missingRequiredDocuments(answers);
  const svc = createServiceClient();
  const { data: done, error } = await svc
    .from("applications")
    .update({
      full_name: parsed.data.fullName,
      // email stays as created: the typed field in the form is ignored here.
      education_level: parsed.data.educationLevel,
      heard_about: parsed.data.heardAbout ?? null,
      ...(source ? { source } : {}),
      answers: answers as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
      status: "submitted",
      submitted_at: new Date().toISOString(),
    })
    .eq("id", target.id)
    .eq("tenant_id", cap.tenantId)
    .eq("status", "draft")
    .select("id");
  if (error) return { error: "Couldn't submit your application — please try again." };
  // Lost a race (submitted or changed between the check and the write): nothing was written.
  if (!done || done.length !== 1) return { error: CAPABILITY_ENDED_MESSAGE };

  await svc.from("profiles").update({ full_name: parsed.data.fullName }).eq("id", target.userId).is("full_name", null);
  const eventId = await notifySubmitted({
    appId: target.id,
    userId: target.userId,
    fullName: parsed.data.fullName,
    email: target.email,
    outstanding,
  });

  // Spent: one submission per capability.
  (await cookies()).delete({ name: CAPABILITY_COOKIE, path: CAPABILITY_COOKIE_OPTIONS.path });
  revalidatePath("/apply");
  revalidatePath("/admin/applications");
  redirect(`/apply?submitted=1&eid=${eventId}`);
}

// ── staff: decide ────────────────────────────────────────────────────────────
// Accept flips the applicant's profile to approved (they become a student);
// reject leaves the profile pending. Both writes happen atomically inside the
// decide_application RPC (027) — instructors can't UPDATE profiles directly.

const decideSchema = z.object({
  applicationId: z.uuid(),
  decision: z.enum(["accepted", "rejected"]),
});

export async function setApplicationStatus(formData: FormData): Promise<void> {
  await requireStaff();
  const parsed = decideSchema.safeParse({
    applicationId: formData.get("applicationId"),
    decision: formData.get("decision"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);

  const supabase = await createClient();
  const { data: app } = await supabase
    .from("applications")
    .select("user_id, status, email, full_name")
    .eq("id", parsed.data.applicationId)
    .maybeSingle();
  if (!app) throw new Error("Application not found");

  const { data: decided, error } = await supabase.rpc("decide_application", {
    p_application_id: parsed.data.applicationId,
    p_decision: parsed.data.decision,
  });
  if (error) throw new Error(`Decision failed: ${error.message}`);
  if (!decided) throw new Error("Application not found");

  // Notify the applicant of the decision (ADR-014). Best-effort.
  try {
    if (app.email) {
      const name = app.full_name ?? "";
      if (parsed.data.decision === "accepted") {
        await sendApplicationAccepted(app.email, name);
      } else {
        await sendApplicationRejected(app.email, name);
      }
    }
  } catch (err) {
    console.error("[applications] decision notify failed:", err);
  }

  revalidatePath("/admin/applications");
  revalidatePath(`/admin/applications/${parsed.data.applicationId}`);
}

// ── staff: re-request documents ──────────────────────────────────────────────
// The automatic chase fires on submit. This is the REVIEW-time counterpart:
// admissions opened the file and it's the wrong document, an unreadable scan,
// or incomplete. The note is what makes it useful — "your diploma photo is cut
// off" is actionable in a way a second identical reminder is not.

const requestDocsSchema = z.object({
  applicationId: z.uuid(),
  note: z.string().trim().max(500).optional(),
});

export async function requestApplicationDocuments(
  formData: FormData
): Promise<void> {
  await requireStaff();
  const parsed = requestDocsSchema.safeParse({
    applicationId: formData.get("applicationId"),
    note: (formData.get("note") as string) || undefined,
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);

  const supabase = await createClient();
  const { data: application, error } = await supabase
    .from("applications")
    .select("id, full_name, email, answers")
    .eq("id", parsed.data.applicationId)
    .is("deleted_at", null)
    .single();
  if (error || !application) throw new Error("Application not found");

  const answers = (application.answers ?? {}) as Record<string, unknown>;
  const outstanding = missingRequiredDocuments(answers);
  // A wrong/unreadable file is still "present" as a path, so admissions must be
  // able to chase it. Fall back to the diploma when nothing is technically
  // missing — that is the only document this gate is about.
  const labels =
    outstanding.length > 0
      ? outstanding.map((doc) => doc.label)
      : ["a supporting document"];

  if (application.email) {
    await sendDocumentsNeeded(
      application.email,
      application.full_name ?? "there",
      labels,
      parsed.data.note
    );
  }

  revalidatePath(`/admin/applications/${parsed.data.applicationId}`);
}

// ── staff: attach a document the applicant sent by other means ──────────────
// Staff case: the applicant emailed a supporting document to staff, and there
// was no way to put it on the application. The browser uploads the file to the
// APPLICANT's folder (storage policy 031 lets staff do that); this records the
// path. The path must sit under that applicant's prefix — never trust a path
// from the client that points at someone else's folder.

const attachDocSchema = z.object({
  applicationId: z.uuid(),
  path: z.string().min(1),
});

export async function attachApplicationDocument(input: {
  applicationId: string;
  path: string;
}): Promise<{ error: string } | null> {
  const staff = await requireStaff();
  const parsed = attachDocSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const { data: application } = await supabase
    .from("applications")
    .select("id, user_id, answers")
    .eq("id", parsed.data.applicationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!application) return { error: "Application not found" };
  if (!parsed.data.path.startsWith(`applications/${application.user_id}/`)) {
    return { error: "That file isn't in this applicant's folder." };
  }

  const answers = (application.answers ?? {}) as Record<string, unknown>;
  const { error } = await supabase
    .from("applications")
    .update({
      answers: {
        ...answers,
        diplomaPath: parsed.data.path,
        diplomaAttachedBy: staff.id,
        diplomaAttachedAt: new Date().toISOString(),
      },
    })
    .eq("id", application.id);
  if (error) {
    console.error("applications action failed", error);
    return { error: "Something went wrong saving that. Please try again." };
  }
  revalidatePath(`/admin/applications/${application.id}`);
  revalidatePath("/admin/applications");
  return null;
}

// ── staff: send the registration-fee payment link ────────────────────────────
// One-click follow-up to an acceptance: emails the applicant a link to pay the
// registration fee (/billing, or the external-payment fallback if that env var is set) and stamps
// answers.paymentLinkSentAt so the review page shows it went out.

const paymentLinkSchema = z.object({ applicationId: z.uuid() });

export async function sendPaymentLinkEmail(formData: FormData): Promise<void> {
  await requireStaff();
  const parsed = paymentLinkSchema.safeParse({
    applicationId: formData.get("applicationId"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);

  const supabase = await createClient();
  const { data: application } = await supabase
    .from("applications")
    .select("id, full_name, email, status, answers")
    .eq("id", parsed.data.applicationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!application) throw new Error("Application not found");
  if (application.status !== "accepted") {
    throw new Error("Only accepted applicants get the payment link");
  }
  if (!application.email) throw new Error("This application has no email");

  await sendPaymentLink(application.email, application.full_name ?? "there");

  const answers =
    typeof application.answers === "object" && application.answers !== null
      ? (application.answers as Record<string, unknown>)
      : {};
  await supabase
    .from("applications")
    .update({
      answers: {
        ...answers,
        paymentLinkSentAt: new Date().toISOString(),
      } as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
    })
    .eq("id", application.id);

  revalidatePath(`/admin/applications/${application.id}`);
}

// ── staff: soft-delete (spam/withdrawn) ──────────────────────────────────────

const deleteSchema = z.object({ applicationId: z.uuid() });

export async function deleteApplication(formData: FormData): Promise<void> {
  await requireStaff();
  const parsed = deleteSchema.safeParse({
    applicationId: formData.get("applicationId"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0].message);

  const supabase = await createClient();
  const { error } = await supabase.rpc("soft_delete", {
    p_kind: "application",
    p_id: parsed.data.applicationId,
  });
  if (error) throw new Error(`Delete failed: ${error.message}`);
  // Deleted applications are hidden from every staff list (the SELECT policy
  // still lets staff read them), so leave the now-gone detail page.
  revalidatePath("/admin/applications");
  revalidatePath("/dashboard");
  redirect("/admin/applications");
}

// ── applicant/student: amend your own application ───────────────────────────
// Edge case: someone submits a bare-bones application, then
// wants to fill it out properly after the fact. There is no going back to
// "draft" for a decided application, so amendment updates the answers in place
// and leaves status (and the student's approval) untouched. Admissions is
// notified so they can re-read it. Owner-scoped; the id comes from auth.
export async function amendApplication(input: ApplicationInput): Promise<FormState> {
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const requiredErr = requiredAnswersError(parsed.data.answers);
  if (requiredErr) return { error: requiredErr };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  if (
    parsed.data.diplomaPath &&
    !parsed.data.diplomaPath.startsWith(`applications/${user.id}/`)
  ) {
    return { error: "Invalid document upload — please re-upload your diploma." };
  }

  const { data: application } = await supabase
    .from("applications")
    .select("id, status, answers")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!application) return { error: "We couldn't find your application." };
  if (application.status === "draft") {
    return { error: "This application hasn't been submitted yet — use Submit." };
  }

  const prior = (application.answers ?? {}) as Record<string, unknown>;
  const priorAgreements = (prior.agreements ?? {}) as Record<string, unknown>;
  const answers: Record<string, unknown> = {
    ...parsed.data.answers,
    ...(parsed.data.diplomaPath
      ? { diplomaPath: parsed.data.diplomaPath }
      : prior.diplomaPath
        ? { diplomaPath: prior.diplomaPath }
        : {}),
    ...(prior.transcriptPath ? { transcriptPath: prior.transcriptPath } : {}),
    // An applicant's legacy registration-fee tick is kept; the new terms are separate.
    agreements: {
      ...(priorAgreements.registrationFee === true ? { registrationFee: true } : {}),
      ...parsed.data.agreements,
    },
    signature: { name: parsed.data.signatureName },
    amendedAt: new Date().toISOString(),
  };

  const { error: updateErr } = await supabase
    .from("applications")
    .update({
      full_name: parsed.data.fullName,
      education_level: parsed.data.educationLevel ?? null,
      // Amending may fill in or change the self-reported answer; `source` is
      // first-touch and is never rewritten here.
      ...(parsed.data.heardAbout ? { heard_about: parsed.data.heardAbout } : {}),
      answers: answers as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
    })
    .eq("id", application.id);
  if (updateErr) {
    return { error: "Couldn't save your changes — please try again." };
  }

  try {
    // Service role bypasses RLS: scope the staff list to the applicant's tenant explicitly,
    // or tenant B's applicants would be mailed to tenant A's admins.
    const notifyTenant = await getTenant();
    if (serviceConfigured() && notifyTenant) {
      const svc = createServiceClient();
      const adminEmails = await staffNotifyEmails(svc, notifyTenant);
      await sendNewApplicationToAdmins(adminEmails, {
        name: `${parsed.data.fullName} (amended)`,
        email: parsed.data.email,
        applicationId: application.id,
      });
    }
  } catch (err) {
    console.error("[applications] amend notify failed:", err);
  }

  revalidatePath("/apply");
  revalidatePath(`/admin/applications/${application.id}`);
  redirect("/apply?amended=1");
}

// ── applicant/student: upload an outstanding document yourself ──────────────
// The "Upload your document" button in the documents-needed email lands here.
// Storage RLS (migration 017) keeps the applicant as owner of their
// `applications/<uid>/` prefix even after approval, so an accepted student can
// still add a diploma they didn't have at apply time. Records the path on
// their OWN application only — the id is derived from auth, never trusted from
// the client.
const selfDocSchema = z.object({
  kind: z.enum(["diploma", "transcript"]),
  path: z.string().min(1),
});

export async function uploadOwnApplicationDocument(input: {
  kind: "diploma" | "transcript";
  path: string;
}): Promise<{ error: string } | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Please sign in first." };

  const parsed = selfDocSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  if (!parsed.data.path.startsWith(`applications/${user.id}/`)) {
    return { error: "That file isn't in your folder. Please re-upload." };
  }

  const { data: application } = await supabase
    .from("applications")
    .select("id, answers")
    .eq("user_id", user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!application) return { error: "We couldn't find your application." };

  const answers = (application.answers ?? {}) as Record<string, unknown>;
  const key = parsed.data.kind === "diploma" ? "diplomaPath" : "transcriptPath";
  const { error } = await supabase
    .from("applications")
    .update({
      answers: { ...answers, [key]: parsed.data.path } as Database["lectern"]["Tables"]["applications"]["Update"]["answers"],
    })
    .eq("id", application.id);
  if (error) {
    console.error("applications action failed", error);
    return { error: "Something went wrong saving that. Please try again." };
  }
  revalidatePath("/apply");
  return null;
}
