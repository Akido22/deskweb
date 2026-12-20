import { POWER_OFF_EVENT, kernelBus } from "../../kernel/bus";
import type { CommandHandler } from "../shell";

export const exit: CommandHandler = async (ctx) => {
  if (ctx.mode === "windowed") {
    ctx.requestExit();
    return 0;
  }
  ctx.io.writeLine("Shutting down DeskWeb...");
  kernelBus.emit(POWER_OFF_EVENT);
  return 0;
};
