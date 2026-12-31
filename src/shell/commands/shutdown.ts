import { POWER_OFF_EVENT, kernelBus } from "../../kernel/bus";
import type { CommandHandler } from "../shell";

/** Power off DeskWeb through the same event as the fullscreen `exit`. */
export const shutdown: CommandHandler = async (ctx) => {
  ctx.io.writeLine("Shutting down DeskWeb...");
  kernelBus.emit(POWER_OFF_EVENT);
  return 0;
};
