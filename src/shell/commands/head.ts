import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";
import {
  BoundedOutput,
  parseLineCount,
  readTextInput,
  splitLines,
} from "./text-io";

const DEFAULT_LINES = 10;

/** Print the first lines of a file or of piped input. */
export const head: CommandHandler = async (ctx, args) => {
  let count = DEFAULT_LINES;
  let file: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "-n") {
      const raw = args[index + 1];
      const parsed = parseLineCount(raw);
      if (parsed === null) {
        ctx.io.writeLine(`head: invalid line count: ${raw ?? ""}`.trimEnd());
        return 1;
      }
      count = parsed;
      index += 1;
    } else if (arg.startsWith("-") && arg.length > 1) {
      ctx.io.writeLine(`head: unknown option: ${arg}`);
      return 1;
    } else if (file === undefined) {
      file = arg;
    }
  }

  const input = await readTextInput(ctx, file);
  if (!input.ok) {
    if (input.reason === "usage") {
      writeUsage(ctx, "head");
    }
    return 1;
  }

  const output = new BoundedOutput(ctx);
  for (const line of splitLines(input.text).slice(0, count)) {
    if (!output.writeLine(line)) {
      break;
    }
  }
  return 0;
};
