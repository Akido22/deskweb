import type { CommandHandler, ShellContext } from "../shell";
import { MAX_DEPTH, MAX_NODES } from "../../vfs";

interface DiskUsage {
  files: number;
  folders: number;
  bytes: number;
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

async function measure(
  ctx: ShellContext,
  path: string,
  depth: number,
  usage: DiskUsage,
): Promise<void> {
  if (depth > MAX_DEPTH) {
    return;
  }
  const entries = await ctx.vfs.ls(path);
  if (!entries.ok) {
    return;
  }
  for (const entry of entries.value) {
    if (entry.type === "dir") {
      usage.folders += 1;
      await measure(ctx, childPath(path, entry.name), depth + 1, usage);
    } else {
      usage.files += 1;
      usage.bytes += entry.size;
    }
  }
}

/** Show how much of the virtual drive is used. Service folders are hidden from ls. */
export const df: CommandHandler = async (ctx) => {
  const usage: DiskUsage = { files: 0, folders: 0, bytes: 0 };
  await measure(ctx, "c:\\", 0, usage);
  ctx.io.writeLine("Drive C: DeskWeb VFS");
  ctx.io.writeLine(`  Files:      ${usage.files}`);
  ctx.io.writeLine(`  Folders:    ${usage.folders}`);
  ctx.io.writeLine(`  Used:       ${usage.bytes} bytes`);
  ctx.io.writeLine(
    `  Node limit: ${MAX_NODES} (${usage.files + usage.folders + 1} used)`,
  );
  return 0;
};
