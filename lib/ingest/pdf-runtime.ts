import "server-only";
import { DOMMatrix, ImageData, Path2D } from "@napi-rs/canvas";

/**
 * Load pdf-parse with the DOM globals pdfjs needs already installed.
 *
 * pdfjs-dist evaluates `const SCALE_MATRIX = new DOMMatrix()` at module scope.
 * pdf-parse's own polyfill does `require("@napi-rs/canvas")` from inside a
 * minified bundle wrapped in try/catch — if that require fails it only warns,
 * and the very next line of pdfjs throws `DOMMatrix is not defined`. That is
 * exactly what happened on Vercel: the dynamic string require is untraceable,
 * so @napi-rs/canvas never made it into the lambda and PDF import 500'd in
 * production while working locally.
 *
 * The static import above is the fix: it makes the dependency (and its native
 * binary) visible to Next's file tracing, and installs the globals before
 * pdf-parse is ever evaluated. The dynamic import below is load-bearing —
 * a static `import { PDFParse } from "pdf-parse"` would be hoisted above these
 * assignments and crash again.
 */
const g = globalThis as Record<string, unknown>;
g.DOMMatrix ??= DOMMatrix;
g.ImageData ??= ImageData;
g.Path2D ??= Path2D;

/**
 * Second Vercel failure (2026-12-10): `Setting up fake worker failed: Cannot
 * find module .../pdfjs-dist/legacy/build/pdf.worker.mjs`. pdfjs falls back to
 * a main-thread "fake worker" that dynamic-imports its worker file by a
 * computed path (webpackIgnore), which file tracing can never see, so the file
 * was missing from the lambda. pdfjs checks `globalThis.pdfjsWorker` first, so
 * we import the worker with a LITERAL specifier (traceable; also listed in
 * next.config.ts outputFileTracingIncludes) and publish it there.
 */
let workerReady: Promise<void> | null = null;
function ensureWorker(): Promise<void> {
  workerReady ??= (async () => {
    if (g.pdfjsWorker) return;
    // @ts-expect-error — pdfjs-dist ships no types for the worker entry
    g.pdfjsWorker = await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  })();
  return workerReady;
}

export async function loadPdfParse() {
  await ensureWorker();
  const { PDFParse } = await import("pdf-parse");
  return PDFParse;
}
