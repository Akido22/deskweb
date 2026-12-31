import { APP_OPEN_EVENT, FILE_OPEN_EVENT, kernelBus } from "../../kernel/bus";
import type { CommandHandler } from "../shell";
import { writeUsage, writeVfsError } from "../format";

/**
 * Open a registered app or a file through its file association. Apps and
 * files are opened through the existing kernel events, so the window manager
 * brings up the GUI even when the command runs in the fullscreen shell.
 */
export const start: CommandHandler = async (ctx, args) => {
  const requested = args[0];
  if (requested === undefined) {
    writeUsage(ctx, "start");
    return 1;
  }
  // start /b <command...> runs a shell line as a background task.
  if (requested.toLowerCase() === "/b") {
    const command = args.slice(1).join(" ").trim();
    if (command.length === 0) {
      writeUsage(ctx, "start");
      return 1;
    }
    const result = ctx.tasks.start(command);
    if (!result.ok) {
      ctx.io.writeLine(result.message);
      return 1;
    }
    ctx.io.writeLine(`Started background task ${result.task.id}: ${command}`);
    return 0;
  }

  const appId = requested.toLowerCase();
  if (ctx.apps.get(appId) !== undefined) {
    kernelBus.emit(APP_OPEN_EVENT, { appId, args: args.slice(1) });
    return 0;
  }

  const pathResult = ctx.vfs.normalize(requested, ctx.cwd);
  if (!pathResult.ok) {
    writeVfsError(ctx, pathResult.error);
    return 1;
  }
  const stat = await ctx.vfs.stat(pathResult.value);
  if (!stat.ok) {
    if (stat.error.code === "E_NOT_FOUND") {
      ctx.io.writeLine(`Unknown application or file: ${requested}`);
    } else {
      writeVfsError(ctx, stat.error);
    }
    return 1;
  }

  if (stat.value.type === "dir") {
    kernelBus.emit(APP_OPEN_EVENT, { appId: "fm", args: [pathResult.value] });
    return 0;
  }
  kernelBus.emit(FILE_OPEN_EVENT, { path: pathResult.value });
  return 0;
};
