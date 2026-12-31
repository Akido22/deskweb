import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";
import { BoundedOutput, readTextInput, splitLines } from "./text-io";

/** Compare two text files line by line; exits 1 when they differ. */
export const fc: CommandHandler = async (ctx, args) => {
  if (args.length < 2) {
    writeUsage(ctx, "fc");
    return 1;
  }
  const first = await readTextInput(ctx, args[0]);
  if (!first.ok) {
    return 1;
  }
  const second = await readTextInput(ctx, args[1]);
  if (!second.ok) {
    return 1;
  }

  const nameA = (first.name ?? "").toUpperCase();
  const nameB = (second.name ?? "").toUpperCase();
  const linesA = splitLines(first.text);
  const linesB = splitLines(second.text);
  const total = Math.max(linesA.length, linesB.length);
  const differing: number[] = [];
  for (let index = 0; index < total; index += 1) {
    if (linesA[index] !== linesB[index]) {
      differing.push(index);
    }
  }
  if (differing.length === 0) {
    ctx.io.writeLine("FC: no differences encountered");
    return 0;
  }

  ctx.io.writeLine(`Comparing files ${nameA} and ${nameB}`);
  const output = new BoundedOutput(ctx);
  let stopped = false;
  for (const index of differing) {
    const block = [
      `***** ${nameA}`,
      linesA[index] ?? "(no line)",
      `***** ${nameB}`,
      linesB[index] ?? "(no line)",
      "*****",
    ];
    for (const line of block) {
      if (!output.writeLine(line)) {
        stopped = true;
        break;
      }
    }
    if (stopped) {
      break;
    }
  }
  ctx.io.writeLine(`FC: ${differing.length} line(s) differ`);
  return 1;
};
