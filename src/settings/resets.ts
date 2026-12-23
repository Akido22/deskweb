/**
 * Data reset helpers used by the Settings control panel.
 *
 * VFS reset restores the exact factory seed (not an empty filesystem) by
 * exporting a fresh MemoryVfs and importing it into the live backend. Shell
 * history, appearance settings and localStorage keys are deliberately left
 * alone. Window layout has its own, separate reset.
 */

import { MemoryVfs, type Result, type Vfs } from "../vfs";
import { WM_LAYOUT_STORAGE_KEY } from "../wm/layout";
import { profileKey } from "../profiles/store";

interface FlushableVfs extends Vfs {
  flush?: () => Promise<void>;
}

/** Replace the live filesystem contents with the factory seed tree. */
export async function resetVfsToFactorySeed(vfs: Vfs): Promise<Result<void>> {
  const seed = new MemoryVfs();
  const exported = await seed.exportJson();
  if (!exported.ok) {
    return exported;
  }
  const imported = await vfs.importJson(exported.value);
  if (!imported.ok) {
    return imported;
  }
  const flushable = vfs as FlushableVfs;
  if (typeof flushable.flush === "function") {
    try {
      await flushable.flush();
    } catch (error) {
      return {
        ok: false,
        error: {
          code: "E_IO",
          message: `Could not save the reset filesystem: ${
            error instanceof Error ? error.message : String(error)
          }`,
        },
      };
    }
  }
  return { ok: true, value: undefined };
}

/** Forget the persisted window layout; the caller reloads afterwards. */
export function resetWindowLayout(storage?: Storage): void {
  const store =
    storage ?? (typeof window === "undefined" ? null : window.localStorage);
  if (!store) {
    return;
  }
  try {
    store.removeItem(profileKey(WM_LAYOUT_STORAGE_KEY));
  } catch {
    // Storage unavailable: nothing to clear.
  }
}
