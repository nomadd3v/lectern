// Component: mobile uploader.
"use client";

import { useCallback, useId, useRef, useState } from "react";
import { Camera, ImageIcon, Loader2, CheckCircle2, XCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { STORAGE_BUCKET } from "@/lib/storage-paths";

/**
 * Phone-side of the QR hand-off (ADR-013). Anonymous page: it presents the HMAC
 * token to POST /api/mobile-upload for each file, gets a one-time signed upload
 * URL, and uploads direct-to-bucket. Camera vs gallery is the `capture`/`accept`
 * split; images are canvas-downscaled first (PDFs are sent as-is).
 */

type Item = {
  id: string;
  name: string;
  status: "uploading" | "done" | "error";
  message?: string;
};

const MAX_EDGE = 2200;
const RESIZE_CAP_BYTES = 8 * 1024 * 1024;

function resizeImage(file: File): Promise<Blob> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(file);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const tryQuality = (q: number): void => {
        canvas.toBlob(
          (blob) => {
            if (!blob) return resolve(file);
            if (blob.size <= RESIZE_CAP_BYTES || q <= 0.5) resolve(blob);
            else tryQuality(q - 0.1);
          },
          "image/jpeg",
          q
        );
      };
      tryQuality(0.85);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export function MobileUploader({ token }: { token: string }): React.ReactElement {
  const cameraId = useId();
  const galleryId = useId();
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  const uploadOne = useCallback(
    async (file: File): Promise<void> => {
      const id = `${file.name}-${Date.now()}-${Math.round(performance.now())}`;
      setItems((prev) => [...prev, { id, name: file.name, status: "uploading" }]);
      const finish = (status: Item["status"], message?: string): void =>
        setItems((prev) => prev.map((it) => (it.id === id ? { ...it, status, message } : it)));

      try {
        const isPdf = file.type === "application/pdf";
        const payload: Blob = isPdf ? file : await resizeImage(file);
        const sendName = isPdf ? file.name : file.name.replace(/\.[^.]+$/, "") + ".jpg";
        const sendType = isPdf ? "application/pdf" : "image/jpeg";

        const res = await fetch("/api/mobile-upload", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token,
            filename: sendName,
            contentType: sendType,
            size: payload.size,
          }),
        });
        const data = (await res.json().catch(() => null)) as
          | { path: string; uploadToken: string; error?: string }
          | null;
        if (!res.ok || !data?.path) {
          return finish("error", data?.error ?? "Upload failed.");
        }

        const supabase = createClient();
        const { error } = await supabase.storage
          .from(STORAGE_BUCKET)
          .uploadToSignedUrl(data.path, data.uploadToken, payload, { contentType: sendType });
        if (error) return finish("error", "Upload failed — try again.");
        finish("done");
      } catch {
        finish("error", "Upload failed — try again.");
      }
    },
    [token]
  );

  const addFiles = useCallback(
    async (list: FileList | null): Promise<void> => {
      if (!list || list.length === 0) return;
      const files = Array.from(list);
      setBusy(true);
      try {
        wakeLockRef.current = await navigator.wakeLock?.request?.("screen").catch(() => null);
      } catch {
        /* wake lock is best-effort */
      }
      for (const file of files) await uploadOne(file);
      try {
        await wakeLockRef.current?.release?.();
      } catch {
        /* ignore */
      }
      wakeLockRef.current = null;
      setBusy(false);
    },
    [uploadOne]
  );

  const doneCount = items.filter((i) => i.status === "done").length;

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 py-8">
      <div className="text-center">
        <h1 className="text-xl font-bold">Upload from your phone</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Take a photo or pick a file. It appears on your computer automatically.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <label htmlFor={cameraId}>
          <input
            id={cameraId}
            type="file"
            accept="image/*"
            capture="environment"
            className="sr-only"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <span className="flex h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-sm font-medium hover:bg-muted">
            <Camera className="h-7 w-7 text-primary" />
            Take a photo
          </span>
        </label>
        <label htmlFor={galleryId}>
          <input
            id={galleryId}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="sr-only"
            onChange={(e) => {
              void addFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <span className="flex h-28 cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed text-sm font-medium hover:bg-muted">
            <ImageIcon className="h-7 w-7 text-primary" />
            Choose file
          </span>
        </label>
      </div>

      {items.length > 0 && (
        <ul className="flex flex-col gap-2">
          {items.map((it) => (
            <li key={it.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm">
              {it.status === "uploading" && <Loader2 className="h-4 w-4 shrink-0 animate-spin" />}
              {it.status === "done" && <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />}
              {it.status === "error" && <XCircle className="h-4 w-4 shrink-0 text-destructive" />}
              <span className="truncate">{it.name}</span>
              {it.message && <span className="ml-auto text-xs text-destructive">{it.message}</span>}
            </li>
          ))}
        </ul>
      )}

      {doneCount > 0 && !busy && (
        <p className="rounded-md bg-success/10 px-4 py-3 text-center text-sm text-success">
          {doneCount} file{doneCount > 1 ? "s" : ""} uploaded — you can return to your computer.
        </p>
      )}
    </div>
  );
}
