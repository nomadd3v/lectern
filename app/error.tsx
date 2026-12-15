"use client";

import { Button } from "@/components/ui/button";

/**
 * Global error boundary — server actions that throw (RLS rejections, network
 * failures) land here instead of Next's raw stack screen.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}): React.ReactElement {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="font-display text-2xl font-bold">Something went wrong</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        The last action couldn&apos;t be completed. If this keeps happening, let
        your administrator know{error.digest ? ` (reference ${error.digest})` : ""}.
      </p>
      <div className="flex gap-3">
        <Button onClick={reset}>Try again</Button>
        <Button variant="outline" onClick={() => (window.location.href = "/dashboard")}>
          Back to dashboard
        </Button>
      </div>
    </div>
  );
}
