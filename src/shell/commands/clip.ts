import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";
import {
  clearFileClipboard,
  getFileClipboard,
  setFileClipboard,
  type FileClipboardMode,
} from "../../kernel/file-clipboard";

/** Shared file clipboard: `clip [copy|cut <path>|clear]`. */
export const clip: CommandHandler = async (ctx, args) => {
  const action = (args[0] ?? "").toLowerCase();

  if (action === "") {
    const item = getFileClipboard();
    ctx.io.writeLine(
      item
        ? `${item.mode === "copy" ? "Copy" : "Cut"}: ${item.path.toUpperCase()}`
        : "Clipboard is empty",
    );
    return 0;
  }

  if (action === "clear") {
    clearFileClipboard();
    ctx.io.writeLine("Clipboard cleared.");
    return 0;
  }

  if (action !== "copy" && action !== "cut") {
    writeUsage(ctx, "clip", "[copy <path>|cut <path>|clear]");
    return 1;
  }

  const target = args[1];
  if (target === undefined) {
    writeUsage(ctx, "clip", "[copy <path>|cut <path>|clear]");
    return 1;
  }
  const normalized = ctx.vfs.normalize(target, ctx.cwd);
  if (!normalized.ok) {
    writeVfsError(ctx, normalized.error);
    return 1;
  }
  const stat = await ctx.vfs.stat(normalized.value);
  if (!stat.ok) {
    writeVfsError(ctx, stat.error);
    return 1;
  }
  const mode: FileClipboardMode = action === "copy" ? "copy" : "cut";
  setFileClipboard({
    mode,
    path: normalized.value,
    name: stat.value.name,
    type: stat.value.type,
  });
  ctx.io.writeLine(`${mode === "copy" ? "Copied" : "Cut"} ${stat.value.name}`);
  return 0;
};
