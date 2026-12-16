import type { CommandHandler } from "../shell";

export const echo: CommandHandler = async (ctx, args) => {
  ctx.io.write(args.join(" "));
  return 0;
};
