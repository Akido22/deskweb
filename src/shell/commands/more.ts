import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";

/** Number of lines printed before a `-- More --` marker. */
export const MORE_PAGE_LINES = 20;

export const more: CommandHandler = async (ctx, args) => {
  const file = args[0];
  let content: string;

  if (file !== undefined) {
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
    content = readResult.value;
  } else if (ctx.stdin !== undefined) {
    content = ctx.stdin;
  } else {
    writeUsage(ctx, "more", "<file>");
    return 1;
  }

  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }

  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0 && index % MORE_PAGE_LINES === 0) {
      ctx.io.writeLine("-- More --");
    }
    ctx.io.writeLine(lines[index] ?? "");
  }
  return 0;
};
