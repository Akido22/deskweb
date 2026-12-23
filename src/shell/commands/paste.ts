import type { CommandHandler, ShellContext } from "../shell";
import { writeUsage, writeVfsError } from "../format";
import {
  clearFileClipboard,
  getFileClipboard,
} from "../../kernel/file-clipboard";

export const PASTE_MAX_ARGS = 1;

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

async function resolveDestination(
  ctx: ShellContext,
  args: string[],
): Promise<string | null> {
  if (args.length > PASTE_MAX_ARGS) {
    writeUsage(ctx, "paste", "[directory]");
    return null;
  }
  const target = args[0];
  if (target === undefined) {
    return ctx.cwd;
  }
  const normalized = ctx.vfs.normalize(target, ctx.cwd);
  if (!normalized.ok) {
    writeVfsError(ctx, normalized.error);
    return null;
  }
  const stat = await ctx.vfs.stat(normalized.value);
  if (!stat.ok) {
    writeVfsError(ctx, stat.error);
    return null;
  }
  if (stat.value.type !== "dir") {
    ctx.io.writeLine(`Not a directory: ${normalized.value.toUpperCase()}`);
    return null;
  }
  return normalized.value;
}

/** Paste the shared file clipboard into the current or a given directory. */
export const paste: CommandHandler = async (ctx, args) => {
  const item = getFileClipboard();
  if (!item) {
    ctx.io.writeLine("Clipboard is empty");
    return 1;
  }
  const directory = await resolveDestination(ctx, args);
  if (directory === null) {
    return 1;
  }
  const destination = childPath(directory, item.name);
  if (destination.toLowerCase() === item.path.toLowerCase()) {
    ctx.io.writeLine("Item is already in this folder");
    return 1;
  }
  const result =
    item.mode === "copy"
      ? await ctx.vfs.copy(item.path, destination)
      : await ctx.vfs.move(item.path, destination);
  if (!result.ok) {
    writeVfsError(ctx, result.error);
    return 1;
  }
  if (item.mode === "cut") {
    clearFileClipboard();
  }
  ctx.io.writeLine(
    `${item.mode === "copy" ? "Copied" : "Moved"} ${item.name} to ${directory.toUpperCase()}`,
  );
  return 0;
};
