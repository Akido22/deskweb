import {
  decodeBase64,
  decodeUtf8,
  encodeBase64,
  encodeUtf8,
  TEXT_MIME,
} from "./binary";
import {
  fail,
  ok,
  type Result,
  type Vfs,
  type VfsDirNode,
  type VfsFileNode,
} from "./types";

export const HISTORY_DIR_NAME = ".deskweb-versions";
export const HISTORY_INDEX_NAME = "_index.json";
export const HISTORY_INDEX_PATH = `c:\\${HISTORY_DIR_NAME}\\${HISTORY_INDEX_NAME}`;
export const HISTORY_VERSION_LIMIT = 10;

export type FileVersionReason = "overwrite" | "delete";

export interface FileVersion {
  id: string;
  /** Normalized lowercase VFS path of the original file. */
  path: string;
  name: string;
  mime: string;
  size: number;
  mtime: number;
  savedAt: number;
  reason: FileVersionReason;
  /** Base64-encoded bytes; kept in the hidden history index. */
  data: string;
}

interface HistoryIndex {
  version: 1;
  items: FileVersion[];
}

let versionSequence = 0;

function nextVersionId(): string {
  versionSequence += 1;
  return `ver-${Date.now().toString(36)}-${versionSequence.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFileVersion(value: unknown): value is FileVersion {
  return (
    isRecord(value) &&
    typeof value["id"] === "string" &&
    typeof value["path"] === "string" &&
    typeof value["name"] === "string" &&
    typeof value["mime"] === "string" &&
    typeof value["size"] === "number" &&
    typeof value["mtime"] === "number" &&
    typeof value["savedAt"] === "number" &&
    (value["reason"] === "overwrite" || value["reason"] === "delete") &&
    typeof value["data"] === "string"
  );
}

function parseHistory(raw: string): FileVersion[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed["version"] !== 1) {
      return [];
    }
    const items = parsed["items"];
    return Array.isArray(items) ? items.filter(isFileVersion) : [];
  } catch {
    return [];
  }
}

/**
 * Append a version to the hidden VFS history index. Called from BaseVfs before
 * an overwrite/delete. Never throws: versioning must not block the user action.
 */
export function recordHistoryInRoot(
  root: VfsDirNode,
  path: string,
  file: VfsFileNode,
  reason: FileVersionReason,
  now: number,
): void {
  try {
    const existingDir = root.children.get(HISTORY_DIR_NAME);
    if (existingDir && existingDir.type !== "dir") {
      return;
    }
    const historyDir =
      existingDir ??
      ({
        type: "dir",
        name: HISTORY_DIR_NAME,
        children: new Map(),
        mtime: now,
      } satisfies VfsDirNode);
    if (!existingDir) {
      root.children.set(HISTORY_DIR_NAME, historyDir);
    }
    const rawIndex = historyDir.children.get(HISTORY_INDEX_NAME);
    const previous =
      rawIndex?.type === "file" ? parseHistory(decodeUtf8(rawIndex.data)) : [];
    const normalizedPath = path.toLowerCase();
    const record: FileVersion = {
      id: nextVersionId(),
      path: normalizedPath,
      name: file.name,
      mime: file.mime,
      size: file.size,
      mtime: file.mtime,
      savedAt: now,
      reason,
      data: encodeBase64(file.data),
    };
    const samePath = previous.filter((item) => item.path === normalizedPath);
    const others = previous.filter((item) => item.path !== normalizedPath);
    const retained = [record, ...samePath].slice(0, HISTORY_VERSION_LIMIT);
    const index: HistoryIndex = { version: 1, items: [...retained, ...others] };
    const bytes = encodeUtf8(JSON.stringify(index));
    historyDir.children.set(HISTORY_INDEX_NAME, {
      type: "file",
      name: HISTORY_INDEX_NAME,
      data: bytes,
      mime: TEXT_MIME,
      size: bytes.byteLength,
      mtime: now,
    });
    historyDir.mtime = now;
  } catch (error) {
    console.warn(
      `[vfs] Could not record file history: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function readVersionItems(vfs: Vfs): Promise<FileVersion[]> {
  const raw = await vfs.readFile(HISTORY_INDEX_PATH);
  return raw.ok ? parseHistory(raw.value) : [];
}

/** Newest first versions for one normalized VFS path (file may be deleted). */
export async function listFileVersions(
  vfs: Vfs,
  path: string,
): Promise<FileVersion[]> {
  const normalized = vfs.normalize(path, "c:\\");
  if (!normalized.ok) {
    return [];
  }
  return (await readVersionItems(vfs))
    .filter((item) => item.path === normalized.value)
    .sort((a, b) => b.savedAt - a.savedAt);
}

/** Newest first history across all paths, useful for deleted files. */
export async function listAllFileVersions(
  vfs: Vfs,
  limit = 200,
): Promise<FileVersion[]> {
  return (await readVersionItems(vfs))
    .slice()
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, limit);
}

export async function loadFileVersion(
  vfs: Vfs,
  id: string,
): Promise<Result<FileVersion>> {
  const version = (await readVersionItems(vfs)).find((item) => item.id === id);
  return version ? ok(version) : fail("E_NOT_FOUND", "File version not found");
}

/**
 * Restore saved bytes through normal VFS write. If a file exists now, writeData
 * records it as a fresh overwrite version, so the restore itself is reversible.
 */
export async function restoreFileVersion(
  vfs: Vfs,
  id: string,
): Promise<Result<FileVersion>> {
  const loaded = await loadFileVersion(vfs, id);
  if (!loaded.ok) {
    return loaded;
  }
  const bytes = decodeBase64(loaded.value.data);
  if (!bytes) {
    return fail("E_IO", "Stored file version is damaged");
  }
  const written = await vfs.writeBinary(loaded.value.path, bytes, {
    mime: loaded.value.mime,
  });
  return written.ok ? ok(loaded.value) : written;
}
