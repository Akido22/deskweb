import type { CommandHandler } from "../shell";

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

export const timeCommand: CommandHandler = async (ctx) => {
  const now = new Date();
  ctx.io.writeLine(
    `Current time is ${twoDigits(now.getHours())}:${twoDigits(now.getMinutes())}:${twoDigits(now.getSeconds())}`,
  );
  return 0;
};
