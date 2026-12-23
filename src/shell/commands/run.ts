import { APP_OPEN_EVENT, kernelBus } from "../../kernel/bus";
import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

/** Built-ins that keep their historical error before the registry check. */
const LEGACY_RUNNABLE_APPS = new Set([
  "terminal",
  "notepad",
  "calc",
  "fm",
  "paint",
]);

export const run: CommandHandler = async (ctx, args) => {
  const requested = args[0];
  if (requested === undefined) {
    writeUsage(ctx, "run", "<app> [args...]");
    return 1;
  }

  const appId = requested.toLowerCase();
  const registered = ctx.apps.get(appId) !== undefined;
  if (!LEGACY_RUNNABLE_APPS.has(appId) && !registered) {
    ctx.io.writeLine(`Unknown application: ${requested}`);
    return 1;
  }

  if (ctx.mode === "fullscreen") {
    ctx.io.writeLine("Application can only run in GUI mode. Type 'win' first.");
    return 1;
  }

  if (!registered) {
    ctx.io.writeLine(`Unknown application: ${requested}`);
    return 1;
  }

  kernelBus.emit(APP_OPEN_EVENT, {
    appId,
    args: args.slice(1),
  });
  return 0;
};
