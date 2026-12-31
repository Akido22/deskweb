import { abortableDelay } from "../abort";
import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

/** Upper bound for a single sleep so a forgotten command cannot wait forever. */
export const MAX_SLEEP_SECONDS = 300;

/** Pause for a number of seconds; returns 1 when cancelled by taskkill. */
export const sleep: CommandHandler = async (ctx, args) => {
  const raw = args[0];
  if (raw === undefined) {
    writeUsage(ctx, "sleep");
    return 1;
  }
  if (!/^\d+(?:\.\d+)?$/.test(raw)) {
    ctx.io.writeLine(`sleep: invalid number of seconds: ${raw}`);
    return 1;
  }
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds > MAX_SLEEP_SECONDS) {
    ctx.io.writeLine(`sleep: maximum is ${MAX_SLEEP_SECONDS} seconds`);
    return 1;
  }
  const completed = await abortableDelay(seconds * 1000, ctx.signal);
  return completed ? 0 : 1;
};
