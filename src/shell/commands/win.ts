import type { CommandHandler } from "../shell";

export const win: CommandHandler = async (ctx) => {
  ctx.requestWinMode();
  return 0;
};
