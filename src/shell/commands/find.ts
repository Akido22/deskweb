import type { DirEntry } from "../../vfs";
import type { CommandHandler, ShellContext } from "../shell";
import { writeUsage, writeVfsError } from "../format";

/** Maximum directory levels searched below the starting directory. */
export const FIND_MAX_DEPTH = 16;
/** Maximum number of entries visited before the search stops. */
export const FIND_MAX_VISITED = 2000;

interface FindState {
  visited: number;
  truncated: boolean;
}

function sortEntries(entries: readonly DirEntry[]): DirEntry[] {
  return [...entries].sort((left, right) => {
    if (left.type !== right.type) {
      return left.type === "dir" ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

async function search(
  ctx: ShellContext,
  dirPath: string,
  entries: readonly DirEntry[],
  depth: number,
  pattern: string,
  state: FindState,
): Promise<void> {
  for (const entry of sortEntries(entries)) {
    if (state.visited >= FIND_MAX_VISITED) {
      state.truncated = true;
      return;
    }
    state.visited += 1;

    const path = childPath(dirPath, entry.name);
    if (entry.name.toLowerCase().includes(pattern)) {
      ctx.io.writeLine(path.toUpperCase());
    }

    if (entry.type === "dir" && depth < FIND_MAX_DEPTH) {
      const childEntries = await ctx.vfs.ls(path);
      if (childEntries.ok) {
        await search(
          ctx,
          path,
          childEntries.value,
          depth + 1,
          pattern,
          state,
        );
      }
    }
  }
}

export const findCommand: CommandHandler = async (ctx, args) => {
  const rawPattern = args[0];
  if (rawPattern === undefined || rawPattern.length === 0) {
    writeUsage(ctx, "find", "<pattern> [path]");
    return 1;
  }
  const pattern = rawPattern.toLowerCase();

  const target = args[1];
  let path = ctx.cwd;
  if (target !== undefined) {
    const pathResult = ctx.vfs.normalize(target, ctx.cwd);
    if (!pathResult.ok) {
      writeVfsError(ctx, pathResult.error);
      return 1;
    }
    path = pathResult.value;
  }

  const rootEntries = await ctx.vfs.ls(path);
  if (!rootEntries.ok) {
    writeVfsError(ctx, rootEntries.error);
    return 1;
  }

  const state: FindState = { visited: 0, truncated: false };
  await search(ctx, path, rootEntries.value, 0, pattern, state);
  if (state.truncated) {
    ctx.io.writeLine(
      `... search truncated (${FIND_MAX_VISITED} entries limit)`,
    );
  }
  return 0;
};
