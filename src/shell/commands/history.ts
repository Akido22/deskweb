import type { CommandHandler } from "../shell";

export const historyCommand: CommandHandler = async (ctx, args) => {
  const pattern = args.length > 0 ? args.join(" ").toLowerCase() : undefined;
  const lines: string[] = [];

  ctx.history.entries().forEach((entry, index) => {
    if (
      pattern !== undefined &&
      !entry.toLowerCase().includes(pattern)
    ) {
      return;
    }
    lines.push(`${String(index + 1).padStart(4)}  ${entry}`);
  });

  if (lines.length === 0) {
    ctx.io.writeLine(
      pattern === undefined
        ? "No commands in history."
        : `No history entries match: ${pattern}`,
    );
    return 0;
  }
  for (const line of lines) {
    ctx.io.writeLine(line);
  }
  return 0;
};
