import type { Tier } from "@/lib/pricing";

/** Live classes are recorded and a student's questions and comments are in the recording. */
export const RECORDING_NOTICE =
  "Live classes are recorded, and your questions and comments appear in the recording.";

/**
 * The acknowledgment the payer ticks before any charge (stored as terms_accepted_at by the
 * server). Plain text, shared by the checkout modal and its tests. The Live version carries
 * the recording notice.
 */
export function termsLabel(tier: Tier): string {
  const base = "I understand every fee is non-refundable, including installments already paid.";
  return tier === "live" ? `${base} ${RECORDING_NOTICE}` : base;
}
