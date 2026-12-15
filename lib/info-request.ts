import { z } from "zod";

/**
 * Pure pieces of the "Request info" step (no I/O, so they are unit-testable).
 * The server action lives in lib/actions/info-requests.ts.
 */

export const infoRequestSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, "Please enter your name")
    .max(120, "That name is too long"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "That email is too long")
    .pipe(z.email("Please enter a valid email")),
  // Optional. When given, it must be a number we can actually call or text.
  phone: z
    .string()
    .trim()
    .max(40, "That phone number is too long")
    .refine(
      (v) => v === "" || v.replace(/\D/g, "").length >= 10,
      "Please enter a phone number we can reach you on, or leave it blank"
    )
    .transform((v) => (v === "" ? null : v)),
  consent: z.literal(true, {
    message: "Please tick the box so we know it's OK to contact you",
  }),
});

export type InfoRequestInput = z.infer<typeof infoRequestSchema>;

/** Result of the action: an error, or success with the shared Meta event id. */
export type InfoRequestState =
  | { error: string }
  | { done: true; eventId: string }
  | null;

/** Plain-language consent line shown next to the checkbox (also mirrored in /privacy). */
export const INFO_REQUEST_CONSENT =
  "I agree that Example Seminary may contact me by email, phone or text about the seminary. I can ask to stop at any time.";

/** Shown under the start-application form: sending the form is the agreement (no checkbox). */
export const QUICK_START_CONTACT_NOTICE =
  "By starting, you agree that Example Seminary may contact you about the seminary by email, phone or text. You can ask us to stop at any time.";
