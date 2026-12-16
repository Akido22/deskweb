import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";

export const typeCommand: CommandHandler = async (ctx, args) => {
  const file = args[0];
  if (file === undefined) {
    writeUsage(ctx, "type", "<file>");
    return 1;
  }

  const pathResult = ctx.vfs.normalize(file, ctx.cwd);
  if (!pathResult.ok) {
    writeVfsError(ctx, pathResult.error);
    return 1;
  }
  const contentResult = await ctx.vfs.readFile(pathResult.value);
  if (!contentResult.ok) {
    writeVfsError(ctx, contentResult.error);
    return 1;
  }

  ctx.io.write(contentResult.value);
  return 0;
};
