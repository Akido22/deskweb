import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";
import { readTextInput, splitLines } from "./text-io";

const encoder = new TextEncoder();

/** Count lines, words and UTF-8 bytes in a file or piped input. */
export const wc: CommandHandler = async (ctx, args) => {
  const input = await readTextInput(ctx, args[0]);
  if (!input.ok) {
    if (input.reason === "usage") {
      writeUsage(ctx, "wc");
    }
    return 1;
  }

  const lines = splitLines(input.text).length;
  const words = input.text
    .split(/\s+/)
    .filter((word) => word.length > 0).length;
  const bytes = encoder.encode(input.text).length;
  ctx.io.writeLine(`${lines} lines, ${words} words, ${bytes} bytes`);
  return 0;
};
