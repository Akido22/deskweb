import type { CommandHandler } from "../shell";

export const about: CommandHandler = async (ctx) => {
  ctx.io.writeLine("DeskWeb 0.8.0 «Beige» — a retro browser OS.");
  ctx.io.writeLine(
    "A DOS-style shell and Windows 1/2/3-style window manager.",
  );
  ctx.io.writeLine("Read C:\\DESKWEB\\DOCS\\README.TXT for details.");
  return 0;
};
