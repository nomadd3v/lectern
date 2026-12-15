import type { NextConfig } from "next";
import { buildCsp } from "./lib/csp";

// Baseline security headers plus a Content-Security-Policy (lib/csp.ts). Set
// CSP_MODE=report-only to log violations instead of blocking while trying a new embed.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: process.env.CSP_MODE === "report-only" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy",
    value: buildCsp({ supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV !== "production" }),
  },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), usb=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Dev-only: extra hostnames allowed to reach the dev server (e.g. a phone on
  // the LAN). No effect on production builds. Add yours here.
  allowedDevOrigins: ["dev-host.example.test"],
  // pdf-parse/pdfjs-dist must stay unbundled: pdfjs resolves its worker file
  // relative to its own module path, which Turbopack bundling breaks
  // ("Setting up fake worker failed: Cannot find module …pdf.worker.mjs").
  // Staff Guide markdown is read from disk at request time (lib/staff-guide.ts);
  // make sure serverless bundles carry it.
  // The pdfjs fake-worker file is loaded by computed path, so tracing misses it
  // (prod PDF import crash 2026-12-10). Force it, and the native canvas, into
  // every function bundle that can run the import server actions.
  outputFileTracingIncludes: {
    "/help/**": ["./content/staff-guide/**/*"],
    "/courses/*/manage/import": [
      "./node_modules/pdfjs-dist/legacy/build/**/*",
      "./node_modules/pdfjs-dist/package.json",
    ],
  },
  serverExternalPackages: ["pdf-parse", "pdfjs-dist", "@napi-rs/canvas"],
};

export default nextConfig;
