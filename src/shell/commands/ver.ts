import type { CommandHandler } from "../shell";

export const ver: CommandHandler = async (ctx) => {
  ctx.io.writeLine("DeskWeb 0.9.1 «Beige»");
  return 0;
};
