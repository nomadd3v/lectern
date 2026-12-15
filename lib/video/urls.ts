/** Pure URL helpers for gated class video (ADR-025). No secrets, no I/O. */

/** A Stream video uid / Mux playback id: 16-64 alphanumerics (matches migration 047's check). */
export function isVideoUid(s: unknown): s is string {
  return typeof s === "string" && /^[A-Za-z0-9]{16,64}$/.test(s);
}

/** Customer codes are lowercase alphanumerics (customer-<code>.cloudflarestream.com). */
export function isCustomerCode(s: unknown): s is string {
  return typeof s === "string" && /^[a-z0-9]{8,32}$/.test(s);
}

/** The signed-token iframe URL. `token` is the JWT (it stands in for the uid in the path). */
export function streamEmbedUrl(customerCode: string, token: string): string {
  if (!isCustomerCode(customerCode)) throw new Error("invalid Stream customer code");
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error("invalid Stream token");
  }
  return `https://customer-${customerCode}.cloudflarestream.com/${token}/iframe`;
}
