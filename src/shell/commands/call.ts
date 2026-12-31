import { BatchRunner } from "../batch";
import type { CommandHandler } from "../shell";
import { writeUsage } from "../format";

/** Run a batch script (.bat/.cmd or a name without extension). `batch` is an alias. */
export const call: CommandHandler = async (ctx, args) => {
  const target = args[0];
  if (target === undefined) {
    writeUsage(ctx, "call");
    return 1;
  }
  const runner = new BatchRunner(ctx);
  return runner.runFile(target, args.slice(1));
};
