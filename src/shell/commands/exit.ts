import type { CommandHandler } from "../shell";

export const exit: CommandHandler = async (ctx) => {
  if (ctx.mode !== "windowed") {
    ctx.io.writeLine("Exit is only available in GUI mode.");
    return 1;
  }
  ctx.requestExit();
  return 0;
};
