/**
 * Certificate name sizing. The name is the headline (Lato 900); a short name
 * gets the full 44px, longer ones step down so a 60-character name still sits
 * on at most two balanced lines inside the Letter-landscape frame (≈848px of
 * text width at print, 10in page minus the frame padding).
 *
 * Rough maths at Lato 900 (~0.58em average advance):
 *   44px → ~25 chars/line · 36px → ~40 · 30px → ~48
 * so ≤24 chars is one line at 44px, ≤40 one line at 36px, and anything
 * longer wraps to two lines at 30px (60 chars ≈ 2 × 30).
 */
export type CertNameSize = "xl" | "lg" | "md";

export function certNameSize(name: string): CertNameSize {
  const n = name.trim().length;
  if (n <= 24) return "xl";
  if (n <= 40) return "lg";
  return "md";
}

export const CERT_NAME_CLASS: Record<CertNameSize, string> = {
  xl: "text-[clamp(28px,8vw,44px)]",
  lg: "text-[clamp(24px,6.5vw,36px)]",
  md: "text-[clamp(22px,5.5vw,30px)]",
};
