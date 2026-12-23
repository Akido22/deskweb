/** VFS backup download and restore helpers used by Settings → Data. */

import { type Result, type Vfs } from "../vfs";
import { fail, ok } from "../vfs/types";

export const BACKUP_FILENAME = "deskweb-backup.json";

interface FlushableVfs extends Vfs {
  flush?: () => Promise<void>;
}

/** Export the VFS and offer the JSON as a local browser download. */
export async function downloadVfsBackup(
  vfs: Vfs,
  filename: string = BACKUP_FILENAME,
): Promise<Result<void>> {
  const exported = await vfs.exportJson();
  if (!exported.ok) {
    return exported;
  }
  try {
    const blob = new Blob([exported.value], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.style.display = "none";
    document.body.append(anchor);
    try {
      anchor.click();
    } finally {
      anchor.remove();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 0);
    }
    return ok(undefined);
  } catch (error) {
    return fail(
      "E_IO",
      `Could not download the VFS backup: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

/** Replace the live filesystem with a previously exported backup. */
export async function restoreVfsFromBackup(
  vfs: Vfs,
  json: string,
): Promise<Result<void>> {
  const imported = await vfs.importJson(json);
  if (!imported.ok) {
    return imported;
  }
  const flushable = vfs as FlushableVfs;
  if (typeof flushable.flush === "function") {
    try {
      await flushable.flush();
    } catch (error) {
      return fail(
        "E_IO",
        `Could not save the restored filesystem: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return ok(undefined);
}

/** Read a user-selected File/Blob as text (FileReader fallback for old hosts). */
export function readBackupFile(file: Blob): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () =>
      reject(reader.error ?? new Error("Could not read backup file"));
    reader.readAsText(file);
  });
}
