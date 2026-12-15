// Server actions: view mode.
"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireStaff, VIEW_AS_STUDENT_COOKIE } from "@/lib/auth";
import { safeInternalPath } from "@/lib/safe-redirect";

/** Only same-app paths — never redirect off-site. */
function safeReturnTo(formData: FormData): string {
  const raw = formData.get("returnTo");
  return safeInternalPath(raw, "/dashboard");
}

export async function enterStudentView(formData: FormData): Promise<void> {
  await requireStaff();
  const store = await cookies();
  store.set(VIEW_AS_STUDENT_COOKIE, "1", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  redirect(safeReturnTo(formData));
}

export async function exitStudentView(formData: FormData): Promise<void> {
  await requireStaff();
  const store = await cookies();
  store.delete(VIEW_AS_STUDENT_COOKIE);
  redirect(safeReturnTo(formData));
}
