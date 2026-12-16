import type { CommandHandler } from "../shell";
import { writeVfsError } from "../format";

export const dir: CommandHandler = async (ctx, args) => {
  const target = args[0];
  let path = ctx.cwd;
  if (target !== undefined) {
    const pathResult = ctx.vfs.normalize(target, ctx.cwd);
    if (!pathResult.ok) {
      writeVfsError(ctx, pathResult.error);
      return 1;
    }
    path = pathResult.value;
  }

  const entriesResult = await ctx.vfs.ls(path);
  if (!entriesResult.ok) {
    writeVfsError(ctx, entriesResult.error);
    return 1;
  }

  ctx.io.writeLine(" Volume in drive C is DESKWEB");
  ctx.io.writeLine(` Directory of ${path.toUpperCase()}`);
  ctx.io.writeLine("");
  ctx.io.writeLine("<DIR>    .");
  ctx.io.writeLine("<DIR>    ..");

  let fileCount = 0;
  let fileBytes = 0;
  for (const entry of entriesResult.value) {
    if (entry.type === "dir") {
      ctx.io.writeLine(`<DIR>    ${entry.name}`);
    } else {
      fileCount += 1;
      fileBytes += entry.size;
      ctx.io.writeLine(
        `<FILE>   ${entry.name.padEnd(24)} ${String(entry.size).padStart(8)}`,
      );
    }
  }
  ctx.io.writeLine(
    `         ${fileCount} file(s)          ${fileBytes} bytes`,
  );
  return 0;
};
