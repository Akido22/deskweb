import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";
import {
  BoundedOutput,
  parseLineCount,
  readTextInput,
  splitLines,
} from "./text-io";

const DEFAULT_LINES = 10;

/** Print the last lines of a file or of piped input. */
export const tail: CommandHandler = async (ctx, args) => {
  let count = DEFAULT_LINES;
  let file: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "-n") {
      const raw = args[index + 1];
      const parsed = parseLineCount(raw);
      if (parsed === null) {
        ctx.io.writeLine(`tail: invalid line count: ${raw ?? ""}`.trimEnd());
        return 1;
      }
      count = parsed;
      index += 1;
    } else if (arg.startsWith("-") && arg.length > 1) {
      ctx.io.writeLine(`tail: unknown option: ${arg}`);
      return 1;
    } else if (file === undefined) {
      file = arg;
    }
  }

  const input = await readTextInput(ctx, file);
  if (!input.ok) {
    if (input.reason === "usage") {
      writeUsage(ctx, "tail");
    }
    return 1;
  }

  const lines = splitLines(input.text);
  const start = count === 0 ? lines.length : Math.max(0, lines.length - count);
  const output = new BoundedOutput(ctx);
  for (const line of lines.slice(start)) {
    if (!output.writeLine(line)) {
      break;
    }
  }
  return 0;
};
