import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";
import { BoundedOutput, readTextInput, splitLines } from "./text-io";

/** Print lines containing a literal pattern; exits 1 when nothing matches. */
export const grep: CommandHandler = async (ctx, args) => {
  let ignoreCase = false;
  let showNumbers = false;
  let index = 0;
  for (; index < args.length; index += 1) {
    const arg = args[index] ?? "";
    if (arg === "--") {
      index += 1;
      break;
    }
    if (!arg.startsWith("-") || arg.length === 1) {
      break;
    }
    for (const flag of arg.slice(1)) {
      if (flag === "i") {
        ignoreCase = true;
      } else if (flag === "n") {
        showNumbers = true;
      } else {
        ctx.io.writeLine(`grep: unknown option: -${flag}`);
        return 1;
      }
    }
  }

  const pattern = args[index];
  if (pattern === undefined) {
    writeUsage(ctx, "grep");
    return 1;
  }
  const input = await readTextInput(ctx, args[index + 1]);
  if (!input.ok) {
    return 1;
  }

  const needle = ignoreCase ? pattern.toLowerCase() : pattern;
  const output = new BoundedOutput(ctx);
  const lines = splitLines(input.text);
  let matched = false;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? "";
    const haystack = ignoreCase ? line.toLowerCase() : line;
    if (!haystack.includes(needle)) {
      continue;
    }
    matched = true;
    const rendered = showNumbers ? `${lineIndex + 1}:${line}` : line;
    if (!output.writeLine(rendered)) {
      break;
    }
  }
  return matched ? 0 : 1;
};
