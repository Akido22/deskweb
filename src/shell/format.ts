import { t } from "../i18n";
import type { VfsError, VfsErrorCode } from "../vfs";
import type { ShellContext } from "./shell";

const VFS_ERROR_KEYS: Readonly<Record<VfsErrorCode, string>> = {
  E_NOT_FOUND: "vfs.error.notFound",
  E_ALREADY_EXISTS: "vfs.error.alreadyExists",
  E_NOT_A_DIR: "vfs.error.notADirectory",
  E_IS_A_DIR: "vfs.error.isADirectory",
  E_NOT_EMPTY: "vfs.error.notEmpty",
  E_INVALID_NAME: "vfs.error.invalidName",
  E_INVALID_PATH: "vfs.error.invalidPath",
  E_PATH_ESCAPE: "vfs.error.pathEscape",
  E_IO: "vfs.error.io",
  E_READ_ONLY: "vfs.error.readOnly",
  E_ABORTED: "vfs.error.aborted",
  E_QUOTA: "vfs.error.quota",
};

/** Convert a VFS error code into the user-facing shell message. */
export function formatVfsError(error: VfsError): string {
  const path = error.path ?? "";
  return t(VFS_ERROR_KEYS[error.code], { path });
}

/** Write a formatted VFS error to the command's output stream. */
export function writeVfsError(ctx: ShellContext, error: VfsError): void {
  ctx.io.writeLine(formatVfsError(error));
}

/**
 * Write the standard usage line for a command with missing arguments. The
 * text comes from the command registry; `fallbackArgs` is only used for a
 * command that has no registry entry.
 */
export function writeUsage(
  ctx: ShellContext,
  command: string,
  fallbackArgs?: string,
): void {
  const definition = ctx.registry.get(command);
  if (definition !== undefined) {
    ctx.io.writeLine(`Usage: ${definition.usage}`);
    return;
  }
  ctx.io.writeLine(`Usage: ${command} ${fallbackArgs ?? ""}`.trimEnd());
}
