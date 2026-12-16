import type { CommandHandler } from "../shell";
import { writeVfsError } from "../format";

export const cd: CommandHandler = async (ctx, args) => {
  const target = args[0];
  if (target === undefined) {
    ctx.io.writeLine(ctx.cwd.toUpperCase());
    return 0;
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
  if (statResult.value.type !== "dir") {
    ctx.io.writeLine(`Not a directory: ${pathResult.value}`);
    return 1;
  }

  ctx.setCwd(pathResult.value);
  return 0;
};
