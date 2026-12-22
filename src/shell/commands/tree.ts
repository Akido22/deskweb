import type { DirEntry } from "../../vfs";
import type { CommandHandler, ShellContext } from "../shell";
import { writeVfsError } from "../format";

/** Maximum number of directory levels shown below the starting directory. */
export const TREE_MAX_DEPTH = 6;
/** Maximum number of entries printed before the tree stops. */
export const TREE_MAX_ENTRIES = 200;

interface TreeState {
  count: number;
  truncated: boolean;
  depthLimited: boolean;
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

async function walk(
  ctx: ShellContext,
  dirPath: string,
  entries: readonly DirEntry[],
  depth: number,
  prefix: string,
  state: TreeState,
): Promise<void> {
  const sorted = sortEntries(entries);
  for (let index = 0; index < sorted.length; index += 1) {
    const entry = sorted[index];
    if (entry === undefined) {
      continue;
    }
    if (state.count >= TREE_MAX_ENTRIES) {
      state.truncated = true;
      return;
    }

    const isLast = index === sorted.length - 1;
    const connector = isLast ? "`-- " : "|-- ";
    const label = entry.type === "dir" ? `${entry.name}\\` : entry.name;
    ctx.io.writeLine(`${prefix}${connector}${label}`);
    state.count += 1;

    if (entry.type !== "dir") {
      continue;
    }
    if (depth >= TREE_MAX_DEPTH) {
      state.depthLimited = true;
      continue;
    }

    const path = childPath(dirPath, entry.name);
    const childEntries = await ctx.vfs.ls(path);
    if (!childEntries.ok) {
      continue;
    }
    await walk(
      ctx,
      path,
      childEntries.value,
      depth + 1,
      `${prefix}${isLast ? "    " : "|   "}`,
      state,
    );
  }
}

export const tree: CommandHandler = async (ctx, args) => {
  const target = args[0];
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

  ctx.io.writeLine(`Directory tree for ${path.toUpperCase()}`);
  const state: TreeState = {
    count: 0,
    truncated: false,
    depthLimited: false,
  };
  await walk(ctx, path, rootEntries.value, 0, "", state);

  if (state.truncated) {
    ctx.io.writeLine(
      `... tree truncated (${TREE_MAX_ENTRIES} entries limit)`,
    );
  }
  if (state.depthLimited) {
    ctx.io.writeLine(
      `... tree depth limited to ${TREE_MAX_DEPTH} levels`,
    );
  }
  return 0;
};
