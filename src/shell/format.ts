import type { VfsError } from "../vfs";
import type { ShellContext } from "./shell";

/** Convert a VFS error code into the user-facing shell message. */
export function formatVfsError(error: VfsError): string {
  const path = error.path ?? "";
  switch (error.code) {
    case "E_NOT_FOUND":
      return `File not found: ${path}`;
    case "E_ALREADY_EXISTS":
      return `File already exists: ${path}`;
    case "E_NOT_A_DIR":
      return `Not a directory: ${path}`;
    case "E_IS_A_DIR":
      return `Is a directory: ${path}`;
    case "E_NOT_EMPTY":
      return `Directory not empty: ${path}`;
    case "E_INVALID_NAME":
      return `Invalid name: ${path}`;
    case "E_INVALID_PATH":
      return `Invalid path: ${path}`;
    case "E_PATH_ESCAPE":
      return "Cannot go above root";
    case "E_IO":
      return `I/O error: ${path}`;
    case "E_READ_ONLY":
      return `Read-only: ${path}`;
  }
}

/** Write a formatted VFS error to the command's output stream. */
export function writeVfsError(ctx: ShellContext, error: VfsError): void {
  ctx.io.writeLine(formatVfsError(error));
}

/** Write the standard usage line for a command with missing arguments. */
export function writeUsage(
  ctx: ShellContext,
  command: string,
  args: string,
): void {
  ctx.io.writeLine(`Usage: ${command} ${args}`.trimEnd());
}
