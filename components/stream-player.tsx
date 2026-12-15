// Component: stream player.
"use client";

import { useEffect, useState, useTransition } from "react";
import { renewLessonPlayback } from "@/lib/actions/video";
import { Button } from "@/components/ui/button";

/**
 * Gated class video player (ADR-025). The src is ONLY ever a server-signed token URL
 * (lib/video/playback.ts); never build it from a client-supplied id. JSX iframe, no string
 * HTML (ADR-008). When the token expires it offers "Continue watching" to mint a new one.
 */
export function StreamPlayer({
  courseId,
  lessonId,
  embedUrl,
  expiresAt,
  title,
}: {
  courseId: string;
  lessonId: string;
  embedUrl: string;
  expiresAt: string;
  title: string;
}): React.ReactElement {
  const [src, setSrc] = useState(embedUrl);
  const [exp, setExp] = useState(expiresAt);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const ms = Math.max(0, new Date(exp).getTime() - Date.now());
    // setTimeout caps at ~24.8 days; 6 h is far below it.
    const t = setTimeout(() => setExpired(true), ms);
    return () => clearTimeout(t);
  }, [exp]);

  if (expired) {
    return (
      <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-lg bg-muted p-4 text-center">
        <p className="text-sm text-muted-foreground">This viewing session has timed out.</p>
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await renewLessonPlayback(courseId, lessonId);
              if (r.ok) {
                setSrc(r.embedUrl);
                setExp(r.expiresAt);
                setExpired(false);
                setError(null);
              } else setError(r.error);
            })
          }
        >
          Continue watching
        </Button>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    );
  }

  return (
    <div className="aspect-video w-full overflow-hidden rounded-lg bg-black">
      <iframe
        src={src}
        title={title}
        className="h-full w-full border-0"
        allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
        allowFullScreen
      />
    </div>
  );
}
