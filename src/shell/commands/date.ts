import type { CommandHandler } from "../shell";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function twoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

export const dateCommand: CommandHandler = async (ctx) => {
  const now = new Date();
  const weekday = WEEKDAYS[now.getDay()] ?? "";
  ctx.io.writeLine(
    `Current date is ${weekday} ${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}-${now.getFullYear()}`,
  );
  return 0;
};
