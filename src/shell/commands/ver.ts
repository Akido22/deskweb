import type { CommandHandler } from "../shell";

export const ver: CommandHandler = async (ctx) => {
  ctx.io.writeLine("DeskWeb 1.0.0 «Amber»");
  return 0;
};
