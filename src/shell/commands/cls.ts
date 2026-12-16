import type { CommandHandler } from "../shell";

export const cls: CommandHandler = async (ctx) => {
  ctx.io.clear();
  return 0;
};
