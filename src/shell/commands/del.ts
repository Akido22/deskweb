import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";
import { moveToRecycle } from "../../vfs/recycle";

export const del: CommandHandler = async (ctx, args) => {
  const target = args[0];
  if (target === undefined) {
    writeUsage(ctx, "del", "<file>");
    return 1;
  }

  const pathResult = ctx.vfs.normalize(target, ctx.cwd);
  if (!pathResult.ok) {
    writeVfsError(ctx, pathResult.error);
    return 1;
  }

  const statResult = await ctx.vfs.stat(pathResult.value);
  if (!statResult.ok) {
    writeVfsError(ctx, statResult.error);
    return 1;
  }
  if (statResult.value.type === "dir") {
    ctx.io.writeLine(`Is a directory: ${pathResult.value}`);
    return 1;
  }

  const recycleResult = await moveToRecycle(ctx.vfs, pathResult.value);
  if (!recycleResult.ok) {
    writeVfsError(ctx, recycleResult.error);
    return 1;
  }
  return 0;
};
