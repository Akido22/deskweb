/**
 * Shared file clipboard for File Manager and the shell.
 *
 * It is intentionally in-memory only: files live in the VFS, and a reload
 * clears the selection just like it clears open windows.
 */

export type FileClipboardMode = "copy" | "cut";

export interface FileClipboardEntry {
  mode: FileClipboardMode;
  path: string;
  name: string;
  type: "file" | "dir";
}

type Listener = (entry: FileClipboardEntry | null) => void;

let current: FileClipboardEntry | null = null;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener(current ? { ...current } : null);
    } catch (error) {
      console.error(
        `[files] Clipboard listener failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

export function getFileClipboard(): FileClipboardEntry | null {
  return current ? { ...current } : null;
}

export function setFileClipboard(entry: FileClipboardEntry): void {
  current = { ...entry };
  notify();
}

export function clearFileClipboard(): void {
  if (current === null) {
    return;
  }
  current = null;
  notify();
}

export function subscribeFileClipboard(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test helper: forget the clipboard without notifying listeners. */
export function resetFileClipboard(): void {
  current = null;
}
