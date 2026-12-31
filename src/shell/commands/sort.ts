import type { CommandHandler } from "../shell";
import { BoundedOutput, readTextInput, splitLines } from "./text-io";

function compareLines(left: string, right: string): number {
  const a = left.toLowerCase();
  const b = right.toLowerCase();
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

/** Sort lines alphabetically (case-insensitive) from a file or piped input. */
export const sort: CommandHandler = async (ctx, args) => {
  let reverse = false;
  let file: string | undefined;
  for (const arg of args) {
    if (arg === "-r") {
      reverse = true;
    } else if (arg.startsWith("-") && arg.length > 1) {
      ctx.io.writeLine(`sort: unknown option: ${arg}`);
      return 1;
    } else if (file === undefined) {
      file = arg;
    }
  }

  const input = await readTextInput(ctx, file);
  if (!input.ok) {
    return 1;
  }

  const direction = reverse ? -1 : 1;
  const lines = [...splitLines(input.text)].sort(
    (left, right) => direction * compareLines(left, right),
  );
  const output = new BoundedOutput(ctx);
  for (const line of lines) {
    if (!output.writeLine(line)) {
      break;
    }
  }
  return 0;
};
