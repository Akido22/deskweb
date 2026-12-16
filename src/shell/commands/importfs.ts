import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";

export const importfs: CommandHandler = async (ctx, args) => {
  const file = args[0];
  if (file === undefined) {
    writeUsage(ctx, "importfs", "<file>");
    return 1;
  }

  const pathResult = ctx.vfs.normalize(file, ctx.cwd);
  if (!pathResult.ok) {
    writeVfsError(ctx, pathResult.error);
    return 1;
  }
  const readResult = await ctx.vfs.readFile(pathResult.value);
  if (!readResult.ok) {
    writeVfsError(ctx, readResult.error);
    return 1;
  }
  const importResult = await ctx.vfs.importJson(readResult.value);
  if (!importResult.ok) {
    writeVfsError(ctx, importResult.error);
    return 1;
  }

  const cwdStat = await ctx.vfs.stat(ctx.cwd);
  if (!cwdStat.ok || cwdStat.value.type !== "dir") {
    ctx.setCwd("c:\\");
  }

  ctx.io.writeLine(`VFS imported from ${pathResult.value.toUpperCase()}`);
  return 0;
};
