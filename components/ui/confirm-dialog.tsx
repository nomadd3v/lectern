// UI primitive: confirm dialog.
"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ConfirmDialogOptions = {
  /** Short question — "Delete this lesson?" */
  title: string;
  /** What happens if they go ahead. */
  description?: React.ReactNode;
  /** The thing being acted on, printed in bold under the title. */
  objectName?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** `destructive` (default) paints the confirm button red. */
  tone?: "destructive" | "default";
};

/**
 * Native `<dialog>` confirmation (replaces `window.confirm`). `showModal()`
 * gives us the focus trap, Escape-to-cancel, and focus return for free; the
 * cancel button takes initial focus so Enter never confirms a destructive
 * action by accident. Backdrop click cancels.
 */
export function ConfirmDialog({
  open,
  onCancel,
  onConfirm,
  title,
  description,
  objectName,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  tone = "destructive",
  pending = false,
}: ConfirmDialogOptions & {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  pending?: boolean;
}): React.ReactElement {
  const ref = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const id = useId();
  const titleId = `${id}-title`;
  const descId = `${id}-desc`;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      cancelRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        // Escape key: keep the element's state in sync with ours.
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel();
      }}
      className="m-auto w-[min(92vw,26rem)] rounded-xl border border-border bg-card p-0 text-foreground shadow-pop backdrop:bg-[rgb(28_27_34/0.45)]"
    >
      <div className="flex flex-col gap-4 p-6">
        <div className="flex gap-3">
          <span
            aria-hidden
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
              tone === "destructive"
                ? "bg-destructive-soft text-destructive-ink"
                : "bg-primary-soft text-primary-ink"
            )}
          >
            <AlertTriangle className="h-5 w-5" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h2
              id={titleId}
              className="font-display text-lg font-bold leading-tight"
            >
              {title}
            </h2>
            {objectName && (
              <p className="truncate text-sm font-semibold" title={objectName}>
                {objectName}
              </p>
            )}
            {description && (
              <p id={descId} className="text-sm text-muted-foreground">
                {description}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            ref={cancelRef}
            type="button"
            variant="outline"
            size="touch"
            className="sm:h-10 sm:text-sm"
            onClick={onCancel}
            disabled={pending}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={tone === "destructive" ? "destructive" : "default"}
            size="touch"
            className="sm:h-10 sm:text-sm"
            onClick={onConfirm}
            disabled={pending}
            aria-busy={pending || undefined}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * Promise-style confirm for imperative call sites (`if (!(await confirm({…})))
 * return;`) — a drop-in for `window.confirm`. Render the returned `dialog`
 * node once in the component tree.
 */
export function useConfirm(): {
  confirm: (opts: ConfirmDialogOptions) => Promise<boolean>;
  dialog: React.ReactElement;
} {
  const [state, setState] = useState<{
    opts: ConfirmDialogOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const confirm = useCallback(
    (opts: ConfirmDialogOptions) =>
      new Promise<boolean>((resolve) => setState({ opts, resolve })),
    []
  );

  const settle = (ok: boolean): void => {
    state?.resolve(ok);
    setState(null);
  };

  const dialog = (
    <ConfirmDialog
      open={state !== null}
      title={state?.opts.title ?? ""}
      description={state?.opts.description}
      objectName={state?.opts.objectName}
      confirmLabel={state?.opts.confirmLabel}
      cancelLabel={state?.opts.cancelLabel}
      tone={state?.opts.tone}
      onCancel={() => settle(false)}
      onConfirm={() => settle(true)}
    />
  );

  return { confirm, dialog };
}
