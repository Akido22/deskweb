/**
 * Recycle Bin stored inside the VFS.
 *
 * Items live in the hidden service directory `C:\.deskweb-recycle` together
 * with an `_index.json` metadata file. Because the data is part of the VFS it
 * is persisted by IndexedDbVfs and included in VFS backups automatically.
 *
 * The VFS move/copy operations are file-only, so directories are recycled by
 * copying their tree and removing the source afterwards.
 */

import {
  RECYCLE_DIR_NAME,
  RECYCLE_ROOT_PATH,
  type Result,
  type Vfs,
} from "./index";
import { fail, ok } from "./types";

const INDEX_NAME = "_index.json";
const INDEX_PATH = `${RECYCLE_ROOT_PATH}\\${INDEX_NAME}`;
const INDEX_VERSION = 1;

export interface RecycleItem {
  id: string;
  name: string;
  originalPath: string;
  type: "file" | "dir";
  deletedAt: number;
}

interface RecycleIndex {
  version: number;
  items: RecycleItem[];
}

let idCounter = 0;

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

function pathSegments(path: string): string[] {
  return path
    .replace(/^c:\\/i, "")
    .split("\\")
    .filter((part) => part.length > 0);
}

function parentPath(path: string): string {
  const parts = pathSegments(path);
  parts.pop();
  return parts.length === 0 ? "c:\\" : `c:\\${parts.join("\\")}`;
}

function baseName(path: string): string {
  const parts = pathSegments(path);
  return parts.length === 0 ? "C:\\" : (parts[parts.length - 1] ?? "");
}

/** Absolute VFS path of the stored copy for a Recycle Bin item. */
export function recycleItemPath(item: Pick<RecycleItem, "id">): string {
  return childPath(RECYCLE_ROOT_PATH, item.id);
}

function isRecycleItem(value: unknown): value is RecycleItem {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const item = value as Partial<RecycleItem>;
  return (
    typeof item.id === "string" &&
    item.id.length > 0 &&
    typeof item.name === "string" &&
    typeof item.originalPath === "string" &&
    (item.type === "file" || item.type === "dir") &&
    typeof item.deletedAt === "number"
  );
}

/** Metadata of every recycled item, newest first. Missing/corrupt index = empty. */
export async function loadRecycleItems(vfs: Vfs): Promise<RecycleItem[]> {
  const result = await vfs.readFile(INDEX_PATH);
  if (!result.ok) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(result.value);
    if (typeof parsed !== "object" || parsed === null) {
      return [];
    }
    const raw = (parsed as { items?: unknown }).items;
    if (!Array.isArray(raw)) {
      return [];
    }
    return raw
      .filter(isRecycleItem)
      .slice()
      .sort((a, b) => b.deletedAt - a.deletedAt);
  } catch {
    return [];
  }
}

async function writeIndex(
  vfs: Vfs,
  items: RecycleItem[],
): Promise<Result<void>> {
  const payload: RecycleIndex = { version: INDEX_VERSION, items };
  return vfs.writeFile(INDEX_PATH, JSON.stringify(payload, null, 2));
}

async function ensureRecycleDir(vfs: Vfs): Promise<Result<void>> {
  const exists = await vfs.exists(RECYCLE_ROOT_PATH);
  if (!exists.ok) {
    return exists;
  }
  if (exists.value) {
    return ok(undefined);
  }
  return vfs.mkdir(RECYCLE_ROOT_PATH);
}

async function copyTree(
  vfs: Vfs,
  source: string,
  destination: string,
): Promise<Result<void>> {
  const stat = await vfs.stat(source);
  if (!stat.ok) {
    return stat;
  }
  if (stat.value.type === "file") {
    const content = await vfs.readBlob(source);
    if (!content.ok) {
      return content;
    }
    return vfs.writeBinary(destination, content.value);
  }
  const made = await vfs.mkdir(destination);
  if (!made.ok) {
    const exists = await vfs.exists(destination);
    if (!exists.ok || !exists.value) {
      return made;
    }
  }
  const children = await vfs.ls(source);
  if (!children.ok) {
    return children;
  }
  for (const child of children.value) {
    const copied = await copyTree(
      vfs,
      childPath(source, child.name),
      childPath(destination, child.name),
    );
    if (!copied.ok) {
      return copied;
    }
  }
  return ok(undefined);
}

function nextId(): string {
  idCounter += 1;
  return `item-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

function isInsideRecycle(path: string): boolean {
  const normalized = path.toLowerCase();
  const root = RECYCLE_ROOT_PATH.toLowerCase();
  return normalized === root || normalized.startsWith(`${root}\\`);
}

/**
 * Move a file or directory into the Recycle Bin. The source is removed only
 * after both the copy and the metadata index were written successfully.
 */
export async function moveToRecycle(
  vfs: Vfs,
  path: string,
): Promise<Result<RecycleItem>> {
  const stat = await vfs.stat(path);
  if (!stat.ok) {
    return stat;
  }
  if (path.toLowerCase() === "c:\\" || isInsideRecycle(path)) {
    return fail(
      "E_READ_ONLY",
      "The Recycle Bin service directory cannot be recycled",
      path,
    );
  }
  const ensured = await ensureRecycleDir(vfs);
  if (!ensured.ok) {
    return ensured;
  }

  let id = nextId();
  for (;;) {
    const occupied = await vfs.exists(recycleItemPath({ id }));
    if (!occupied.ok || !occupied.value) {
      break;
    }
    id = nextId();
  }
  const item: RecycleItem = {
    id,
    name: baseName(path),
    originalPath: path,
    type: stat.value.type,
    deletedAt: Date.now(),
  };
  const storedPath = recycleItemPath(item);
  const copied = await copyTree(vfs, path, storedPath);
  if (!copied.ok) {
    await vfs.rm(storedPath, { recursive: true });
    return copied;
  }

  const items = await loadRecycleItems(vfs);
  const indexed = await writeIndex(vfs, [item, ...items]);
  if (!indexed.ok) {
    await vfs.rm(storedPath, { recursive: true });
    return indexed;
  }

  const removed = await vfs.rm(path, { recursive: true });
  if (!removed.ok) {
    await writeIndex(vfs, items);
    await vfs.rm(storedPath, { recursive: true });
    return removed;
  }
  return ok(item);
}

/**
 * Restore one recycled item to its original path. The item stays in the bin
 * when the parent folder is missing or the destination already exists.
 */
export async function restoreFromRecycle(
  vfs: Vfs,
  id: string,
): Promise<Result<RecycleItem>> {
  const items = await loadRecycleItems(vfs);
  const item = items.find((candidate) => candidate.id === id);
  if (!item) {
    return fail("E_NOT_FOUND", "Item not found in the Recycle Bin");
  }
  const storedPath = recycleItemPath(item);
  const storedStat = await vfs.stat(storedPath);
  if (!storedStat.ok) {
    return fail(
      "E_NOT_FOUND",
      `Recycled data is missing: ${item.name}`,
      storedPath,
    );
  }

  const parent = parentPath(item.originalPath);
  const parentStat = await vfs.stat(parent);
  if (!parentStat.ok || parentStat.value.type !== "dir") {
    return fail(
      "E_NOT_FOUND",
      `Original folder does not exist: ${parent}`,
      item.originalPath,
    );
  }
  const exists = await vfs.exists(item.originalPath);
  if (exists.ok && exists.value) {
    return fail(
      "E_ALREADY_EXISTS",
      `Cannot restore ${item.name}: ${item.originalPath} already exists`,
      item.originalPath,
    );
  }

  const restored = await copyTree(vfs, storedPath, item.originalPath);
  if (!restored.ok) {
    return restored;
  }
  const remaining = items.filter((candidate) => candidate.id !== id);
  const indexed = await writeIndex(vfs, remaining);
  if (!indexed.ok) {
    // Roll the restored copy back so the item remains safely in the bin.
    await vfs.rm(item.originalPath, { recursive: true });
    return indexed;
  }
  await vfs.rm(storedPath, { recursive: true });
  return ok(item);
}

export interface RestoreAllResult {
  restored: RecycleItem[];
  failed: Array<{ item: RecycleItem; message: string }>;
}

/** Restore every recycled item, collecting per-item failures. */
export async function restoreAllFromRecycle(
  vfs: Vfs,
): Promise<RestoreAllResult> {
  const result: RestoreAllResult = { restored: [], failed: [] };
  const items = await loadRecycleItems(vfs);
  for (const item of items) {
    const restored = await restoreFromRecycle(vfs, item.id);
    if (restored.ok) {
      result.restored.push(restored.value);
    } else {
      result.failed.push({ item, message: restored.error.message });
    }
  }
  return result;
}

/** Permanently remove every recycled item and the service directory. */
export async function clearRecycleBin(vfs: Vfs): Promise<Result<void>> {
  const exists = await vfs.exists(RECYCLE_ROOT_PATH);
  if (!exists.ok) {
    return exists;
  }
  if (!exists.value) {
    return ok(undefined);
  }
  return vfs.rm(RECYCLE_ROOT_PATH, { recursive: true });
}

export { RECYCLE_ROOT_PATH, RECYCLE_DIR_NAME };
