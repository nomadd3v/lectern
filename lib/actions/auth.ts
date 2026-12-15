// Server actions: auth.
"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { safeInternalPath } from "@/lib/safe-redirect";
import { getTenant } from "@/lib/tenant";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createHash } from "node:crypto";

export type FormState = { error: string } | null;

/** Only same-app paths — `//evil.com` passes a bare startsWith("/") check. */
function safeNext(value: FormDataEntryValue | null, fallback: string): string {
  return safeInternalPath(value, fallback);
}

const signUpSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name"),
  email: z.email("Please enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

export async function signUp(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = signUpSchema.safeParse({
    fullName: formData.get("fullName"),
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  const supabase = await createClient();
  const tenant = await getTenant();
  // The shared project's site URL belongs to another app — confirmation
  // emails must redirect back to THIS app's origin explicitly.
  const origin = (await headers()).get("origin") ?? "";
  const { error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      // app_source gates the shared-project profile trigger — required.
      data: {
        app_source: "lectern",
        full_name: parsed.data.fullName,
        // The profile trigger stamps tenant_id from this (unknown/absent -> Example).
        ...(tenant ? { tenant_slug: tenant.slug } : {}),
      },
      emailRedirectTo: `${origin}/auth/confirm`,
    },
  });
  // Generic text: the provider's message can reveal whether an address is registered.
  if (error) return { error: "We could not create that account. Check your details or try signing in." };
  redirect("/pending");
}

const signInSchema = z.object({
  email: z.email("Please enter a valid email"),
  password: z.string().min(1, "Please enter your password"),
});

/** Sign-in attempts allowed per client IP and per account, per 15 minutes. */
const SIGNIN_IP_LIMIT = { limit: 20, windowSeconds: 900 };
const SIGNIN_EMAIL_LIMIT = { limit: 8, windowSeconds: 900 };

export async function signIn(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  // App-level throttle on top of the auth provider's own limits: a per-IP cap stops
  // one client spraying many accounts, a per-email cap stops a distributed guess at
  // one account. Fail-open when the counter is unreachable so an outage cannot lock
  // everyone out; the provider limits still apply then.
  const ip = clientIp(await headers());
  const emailKey = createHash("sha256").update(parsed.data.email.toLowerCase()).digest("hex").slice(0, 32);
  const allowed =
    (await rateLimit(`signin:ip:${ip}`, SIGNIN_IP_LIMIT)) &&
    (await rateLimit(`signin:email:${emailKey}`, SIGNIN_EMAIL_LIMIT));
  if (!allowed) return { error: "Too many sign-in attempts. Please wait a few minutes and try again." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "Invalid email or password" };

  redirect(safeNext(formData.get("next"), "/dashboard"));
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

const resetRequestSchema = z.object({
  email: z.email("Please enter a valid email"),
});

/** Sends a password-recovery email. Always reports success (no user enumeration). */
export async function requestPasswordReset(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = resetRequestSchema.safeParse({ email: formData.get("email") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const origin = (await headers()).get("origin") ?? "";
  await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${origin}/auth/confirm?next=/reset-password`,
  });
  redirect("/forgot-password?sent=1");
}

const passwordSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirm: z.string(),
  })
  .refine((v) => v.password === v.confirm, {
    message: "Passwords don't match",
    path: ["confirm"],
  });

/**
 * Sets a new password for the signed-in user — used by both the recovery flow
 * (session established by the emailed link) and the account page. Pending
 * users may change their password too, hence getUser not requireApproved.
 */
export async function updatePassword(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = passwordSchema.safeParse({
    password: formData.get("password"),
    confirm: formData.get("confirm"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
  });
  if (error) return { error: error.message };

  const next = safeNext(formData.get("next"), "");
  redirect(next ? `${next}?password=updated` : "/dashboard");
}

const nameSchema = z.object({
  fullName: z.string().trim().min(2, "Please enter your full name"),
});

export async function updateFullName(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const parsed = nameSchema.safeParse({ fullName: formData.get("fullName") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName })
    .eq("id", user.id);
  if (error) return { error: error.message };
  revalidatePath("/account");
  return null;
}

/**
 * Pre-existing shared-project accounts have no lectern profile (the signup
 * trigger only fires for app_source='lectern'). This lets them create their
 * own pending profile; RLS restricts it to role=student, status=pending.
 */
export async function requestAccess(): Promise<void> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const tenant = await getTenant();
  const { error } = await supabase.from("profiles").insert({
    id: user.id,
    ...(tenant ? { tenant_id: tenant.id } : {}),
    email: user.email ?? "",
    full_name:
      typeof user.user_metadata?.full_name === "string"
        ? user.user_metadata.full_name
        : (user.email ?? "New member"),
  });
  // 23505 = profile already exists (double submit) — already the desired state.
  if (error && error.code !== "23505") {
    throw new Error(`Request failed: ${error.message}`);
  }
  revalidatePath("/pending");
}
