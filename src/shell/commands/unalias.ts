import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

export const unaliasCommand: CommandHandler = async (ctx, args) => {
  if (args.length === 0) {
    writeUsage(ctx, "unalias", "<name>");
    return 1;
  }

  let exit: 0 | 1 = 0;
  for (const rawName of args) {
    const name = rawName.toLowerCase();
    if (ctx.aliases.delete(name)) {
      continue;
    }
    ctx.io.writeLine(`Alias not defined: ${name}`);
    exit = 1;
  }
  return exit;
};
