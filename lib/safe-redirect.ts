/**
 * Same-app path guard for user-supplied redirect targets.
 *
 * `startsWith("/") && !startsWith("//")` is not enough: browsers treat a
 * backslash as a slash, so `/\evil.com` is protocol-relative, and they strip
 * tab/CR/LF while parsing, so `/\t/evil.com` collapses to `//evil.com`.
 * Accept only a single leading slash followed by a non-slash, non-backslash
 * character (or end), with no control characters or backslashes anywhere.
 */
export function isSafeInternalPath(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value[0] !== "/") return false;
  if (value.length > 1 && (value[1] === "/" || value[1] === "\\")) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(value)) return false;
  return true;
}

export function safeInternalPath(value: unknown, fallback: string): string {
  return isSafeInternalPath(value) ? value : fallback;
}
