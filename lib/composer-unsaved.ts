"use client";

// Tiny module-level store: does the lesson composer have unsaved edits (or a
// save in flight)? The class-video notes card reads it so it never writes
// content_md underneath a pending autosave. Single composer per page.
import { useSyncExternalStore } from "react";

let unsaved = false;
const listeners = new Set<() => void>();

export function setComposerUnsaved(v: boolean): void {
  if (unsaved === v) return;
  unsaved = v;
  listeners.forEach((l) => l());
}

export function composerUnsaved(): boolean {
  return unsaved;
}

export function useComposerUnsaved(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => unsaved,
    () => false
  );
}
