import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

/** Close windows by window id or by application id. */
export const taskkill: CommandHandler = async (ctx, args) => {
  if (args.length === 0) {
    writeUsage(ctx, "taskkill");
    return 1;
  }
  const system = ctx.system;
  if (system === undefined) {
    ctx.io.writeLine("System services are unavailable.");
    return 1;
  }

  let exit: 0 | 1 = 0;
  for (const raw of args) {
    const target = raw.toLowerCase();
    const matches = system
      .listWindows()
      .filter(
        (windowInfo) =>
          windowInfo.id.toLowerCase() === target ||
          windowInfo.appId.toLowerCase() === target,
      );
    if (matches.length === 0) {
      ctx.io.writeLine(`No running task matches: ${raw}`);
      exit = 1;
      continue;
    }
    for (const windowInfo of matches) {
      system.closeWindow(windowInfo.id);
      ctx.io.writeLine(
        `Closed window ${windowInfo.id} (${windowInfo.appId}): ${windowInfo.title}`,
      );
    }
  }
  return exit;
};
