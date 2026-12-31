import { RELOAD_REQUEST_EVENT } from "../../settings/store";
import type { CommandHandler } from "../shell";

/** Restart DeskWeb through the host reload request (state is flushed on unload). */
export const reboot: CommandHandler = async (ctx) => {
  if (typeof window === "undefined") {
    ctx.io.writeLine("Restart is not available.");
    return 1;
  }
  ctx.io.writeLine("Restarting DeskWeb...");
  window.dispatchEvent(new Event(RELOAD_REQUEST_EVENT));
  return 0;
};
