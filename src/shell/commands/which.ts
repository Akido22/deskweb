import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

export const which: CommandHandler = async (ctx, args) => {
  if (args.length === 0) {
    writeUsage(ctx, "which");
    return 1;
  }

  let exit: 0 | 1 = 0;
  for (const raw of args) {
    const name = raw.toLowerCase();
    const definition = ctx.registry.get(name);
    if (definition !== undefined) {
      const target = ctx.registry.isAlias(name)
        ? `${name}: alias for ${definition.name} - ${definition.summary}`
        : `${definition.usage} - ${definition.summary}`;
      ctx.io.writeLine(target);
      continue;
    }
    const alias = ctx.aliases.get(name);
    if (alias !== undefined) {
      ctx.io.writeLine(`${name}: alias for ${alias}`);
      continue;
    }
    ctx.io.writeLine(`Command not found: ${raw}`);
    exit = 1;
  }
  return exit;
};
