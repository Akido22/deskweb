import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";

export const copy: CommandHandler = async (ctx, args) => {
  if (args.length !== 2) {
    writeUsage(ctx, "copy", "<src> <dst>");
    return 1;
  }
  const src = args[0] ?? "";
  const dst = args[1] ?? "";

  const srcResult = ctx.vfs.normalize(src, ctx.cwd);
  if (!srcResult.ok) {
    writeVfsError(ctx, srcResult.error);
    return 1;
  }
  const dstResult = ctx.vfs.normalize(dst, ctx.cwd);
  if (!dstResult.ok) {
    writeVfsError(ctx, dstResult.error);
    return 1;
  }

  const result = await ctx.vfs.copy(srcResult.value, dstResult.value);
  if (!result.ok) {
    writeVfsError(ctx, result.error);
    return 1;
  }
  return 0;
};
