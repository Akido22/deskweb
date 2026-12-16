import type { CommandHandler } from "../shell";
import { writeVfsError } from "../format";

export const exportfs: CommandHandler = async (ctx, args) => {
  const file = args[0] ?? "EXPORT.JSON";
  const pathResult = ctx.vfs.normalize(file, ctx.cwd);
  if (!pathResult.ok) {
    writeVfsError(ctx, pathResult.error);
    return 1;
  }

  const jsonResult = await ctx.vfs.exportJson();
  if (!jsonResult.ok) {
    writeVfsError(ctx, jsonResult.error);
    return 1;
  }
  const writeResult = await ctx.vfs.writeFile(
    pathResult.value,
    jsonResult.value,
  );
  if (!writeResult.ok) {
    writeVfsError(ctx, writeResult.error);
    return 1;
  }

  ctx.io.writeLine(`VFS exported to ${pathResult.value.toUpperCase()}`);
  return 0;
};
