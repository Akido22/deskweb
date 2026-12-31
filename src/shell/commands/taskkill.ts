import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

/** Stop background tasks (task-N) or close windows by id/application id. */
export const taskkill: CommandHandler = async (ctx, args) => {
  if (args.length === 0) {
    writeUsage(ctx, "taskkill");
    return 1;
  }
  const system = ctx.system;

  let exit: 0 | 1 = 0;
  for (const raw of args) {
    const target = raw.toLowerCase();
    const task = ctx.tasks.stop(target);
    if (task !== undefined) {
      ctx.io.writeLine(`Stopped background task ${task.id}: ${task.command}`);
      continue;
    }
    if (system === undefined) {
      ctx.io.writeLine("System services are unavailable.");
      return 1;
    }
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
