import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";

export const mkdir: CommandHandler = async (ctx, args) => {
  const target = args[0];
  if (target === undefined) {
    writeUsage(ctx, "mkdir", "<name>");
    return 1;
  }

  const pathResult = ctx.vfs.normalize(target, ctx.cwd);
  if (!pathResult.ok) {
    writeVfsError(ctx, pathResult.error);
    return 1;
  }
  const result = await ctx.vfs.mkdir(pathResult.value);
  if (!result.ok) {
    writeVfsError(ctx, result.error);
    return 1;
  }
  return 0;
};
