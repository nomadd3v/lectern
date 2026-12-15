// Component: mobile upload panel.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Smartphone, Loader2, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createMobileUploadToken,
  listMobileUploads,
  type MobileFile,
} from "@/lib/actions/mobile-upload";
import type { UploadKind, UploadContext } from "@/lib/mobile-upload";

/**
 * Desktop side of the QR upload hand-off (ADR-013). "Upload from phone" mints a
 * capability token, renders it as a QR to `/m/<token>`, and polls the session
 * folder; each new file is handed to `onUploaded`. Reusable across surfaces via
 * `kind` + `ctx`.
 */
export function MobileUploadPanel({
  kind,
  ctx,
  onUploaded,
  buttonLabel = "Upload from phone",
}: {
  kind: UploadKind;
  ctx: UploadContext;
  onUploaded: (file: MobileFile) => void;
  buttonLabel?: string;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [received, setReceived] = useState<MobileFile[]>([]);
  const sidRef = useRef<string | null>(null);
  const seenRef = useRef<Set<string>>(new Set());
  const onUploadedRef = useRef(onUploaded);
  useEffect(() => {
    onUploadedRef.current = onUploaded;
  }, [onUploaded]);

  const start = useCallback(async () => {
    setOpen(true);
    setError(null);
    if (sidRef.current) return; // already minted for this mount
    const res = await createMobileUploadToken(kind, ctx);
    if ("error" in res) {
      setError(res.error);
      return;
    }
    sidRef.current = res.sid;
    const url = `${window.location.origin}/m/${encodeURIComponent(res.token)}`;
    try {
      setQr(await QRCode.toDataURL(url, { width: 200, margin: 1 }));
    } catch {
      setError("Couldn’t render the QR code.");
    }
  }, [kind, ctx]);

  // Poll the session folder while the panel is open.
  useEffect(() => {
    if (!open || !sidRef.current) return;
    let cancelled = false;
    const poll = async (): Promise<void> => {
      const sid = sidRef.current;
      if (!sid) return;
      const { files } = await listMobileUploads(sid, kind, ctx);
      if (cancelled) return;
      const fresh = files.filter((f) => !seenRef.current.has(f.path));
      if (fresh.length) {
        fresh.forEach((f) => {
          seenRef.current.add(f.path);
          onUploadedRef.current(f);
        });
        setReceived((prev) => [...prev, ...fresh]);
      }
    };
    void poll();
    const interval = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
    // sidRef is set inside start(); re-run when qr becomes available.
  }, [open, qr, kind, ctx]);

  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={start} className="gap-2">
        <Smartphone className="h-4 w-4" />
        {buttonLabel}
      </Button>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border bg-muted/30 p-4">
      <p className="text-sm font-medium">Scan with your phone to upload</p>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : qr ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={qr} alt="QR code to upload from your phone" className="h-44 w-44 rounded-md" />
      ) : (
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      )}
      <p className="text-center text-xs text-muted-foreground">
        Point your phone camera at the code, then take a photo or pick a file. It shows up here
        automatically. Link expires in 15 minutes.
      </p>

      {received.length > 0 && (
        <ul className="w-full space-y-1">
          {received.map((f) => (
            <li key={f.path} className="flex items-center gap-2 text-sm text-success">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span className="truncate">{f.name}</span>
            </li>
          ))}
        </ul>
      )}

      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
        Done
      </Button>
    </div>
  );
}
