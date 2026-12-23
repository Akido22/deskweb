import type { WindowManager } from "../wm/wm";
import type { Vfs } from "../vfs";

export interface PersistenceOptions {
  vfs: Vfs;
  /** Only saveLayout() is needed by this coordinator. */
  wm: Pick<WindowManager, "saveLayout">;
  window?: Window;
}

interface FlushableVfs extends Vfs {
  flush?: () => Promise<void>;
  /**
   * Optional synchronous write-ahead snapshot used on pagehide so a pending
   * IndexedDB write cannot be lost on an immediate reload or tab close.
   */
  flushSync?: () => void;
}

let activeCleanup: (() => void) | null = null;

function reportError(label: string, error: unknown): void {
  console.warn(
    `[persistence] ${label}: ${error instanceof Error ? error.message : String(error)}`,
  );
}

/**
 * Flush pending VFS/IndexedDB and WM/localStorage writes when the page is
 * hidden or is about to unload. Shell history is written synchronously by
 * CommandHistory on every accepted command, so it needs no unload hook.
 */
export function initPersistence(options: PersistenceOptions): () => void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }

  const win = options.window ?? window;
  const doc = win.document;
  const flushableVfs = options.vfs as FlushableVfs;

  const flushAll = (): void => {
    if (typeof flushableVfs.flushSync === "function") {
      try {
        flushableVfs.flushSync();
      } catch (error) {
        reportError("VFS synchronous flush failed", error);
      }
    }
    if (typeof flushableVfs.flush === "function") {
      void flushableVfs.flush().catch((error: unknown) => {
        reportError("VFS flush failed", error);
      });
    }
    void options.wm.saveLayout().catch((error: unknown) => {
      reportError("window layout save failed", error);
    });
  };

  const handlePageHide = (): void => {
    flushAll();
  };
  const handleBeforeUnload = (): void => {
    flushAll();
  };
  const handleVisibilityChange = (): void => {
    if (doc.visibilityState === "hidden") {
      flushAll();
    }
  };

  win.addEventListener("pagehide", handlePageHide);
  win.addEventListener("beforeunload", handleBeforeUnload);
  doc.addEventListener("visibilitychange", handleVisibilityChange);

  const cleanup = (): void => {
    win.removeEventListener("pagehide", handlePageHide);
    win.removeEventListener("beforeunload", handleBeforeUnload);
    doc.removeEventListener("visibilitychange", handleVisibilityChange);
  };
  activeCleanup = cleanup;
  return cleanup;
}

/** Remove the active page-lifecycle listeners. */
export function disposePersistence(): void {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
}

/** Generic module lifecycle alias. */
export function init(options: PersistenceOptions): () => void {
  return initPersistence(options);
}

/** Generic module lifecycle alias. */
export function dispose(): void {
  disposePersistence();
}
