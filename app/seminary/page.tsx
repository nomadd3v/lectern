import { permanentRedirect } from "next/navigation";

/**
 * Path alias for the public landing. The canonical portal is the root of
 * lms.example.edu, but "example.edu/seminary" is the address the church
 * hands out in print, so anything proxied or forwarded to /seminary lands in
 * the right place instead of 404ing.
 */
export default function SeminaryAlias(): never {
  permanentRedirect("/");
}
