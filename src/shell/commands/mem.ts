import type { CommandHandler } from "../shell";

interface HeapInfo {
  usedJSHeapSize: number;
  totalJSHeapSize: number;
  jsHeapSizeLimit: number;
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Show the JavaScript heap when the browser exposes performance.memory. */
export const mem: CommandHandler = async (ctx) => {
  const memory =
    typeof performance === "undefined"
      ? undefined
      : (performance as Performance & { memory?: HeapInfo }).memory;
  if (memory === undefined) {
    ctx.io.writeLine("Memory information is not available in this browser.");
    return 0;
  }
  ctx.io.writeLine("DeskWeb memory (JavaScript heap):");
  ctx.io.writeLine(`  Used:    ${megabytes(memory.usedJSHeapSize)}`);
  ctx.io.writeLine(`  Total:   ${megabytes(memory.totalJSHeapSize)}`);
  ctx.io.writeLine(`  Limit:   ${megabytes(memory.jsHeapSizeLimit)}`);
  const windows = ctx.system?.listWindows().length;
  if (windows !== undefined) {
    ctx.io.writeLine(
      `  Windows: ${windows} open, ${ctx.apps.list().length} apps registered`,
    );
  }
  return 0;
};
