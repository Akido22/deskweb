import {
  fail,
  MAX_DEPTH,
  MAX_NODES,
  normalizePathResult,
  ok,
  RECYCLE_DIR_NAME,
  ROOT_PATH,
  validateName,
  VFS_SNAPSHOT_ENCODING,
  VFS_SNAPSHOT_FORMAT,
  VFS_SNAPSHOT_VERSION,
  type DirEntry,
  type Result,
  type SerializedDirNode,
  type SerializedNode,
  type SerializedVfs,
  type Stat,
  type Vfs,
  type VfsDirNode,
  type VfsFileNode,
  type VfsNode,
  type VfsTransferOptions,
} from "./types";
import {
  bytesToBlob,
  decodeBase64,
  decodeUtf8,
  encodeBase64,
  encodeUtf8,
  inferMimeType,
  isArrayBuffer,
  isBlob,
  TEXT_MIME,
} from "./binary";
import { HISTORY_DIR_NAME, recordHistoryInRoot } from "./history";

interface ResolvedPath {
  path: string;
  segments: string[];
  displayName: string | undefined;
}

interface ParentInfo {
  parent: VfsDirNode;
  parentPath: string;
  key: string;
  displayName: string;
}

interface TargetPlan {
  targetPath: string;
  targetSegments: string[];
  parent: VfsDirNode;
  key: string;
  existing: VfsNode | undefined;
  displayName: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function pathFromSegments(segments: string[]): string {
  return segments.length === 0 ? ROOT_PATH : `c:\\${segments.join("\\")}`;
}

/** Create a regular file node. */
export function createFileNode(
  name: string,
  data: Uint8Array,
  mime: string,
  mtime: number,
): VfsFileNode {
  return {
    type: "file",
    name,
    data,
    mime,
    size: data.byteLength,
    mtime,
  };
}

/** Create a UTF-8 text file node. */
function createTextFileNode(
  name: string,
  content: string,
  mtime: number,
): VfsFileNode {
  return createFileNode(name, encodeUtf8(content), TEXT_MIME, mtime);
}

/** Create an empty directory node. */
export function createDirNode(name: string, mtime: number): VfsDirNode {
  return {
    type: "dir",
    name,
    children: new Map<string, VfsNode>(),
    mtime,
  };
}

/** Build the initial VFS tree from VFS_SPEC §7. */
export function createSeedTree(now = Date.now()): VfsDirNode {
  const root = createDirNode("c:", now);
  const deskweb = createDirNode("DESKWEB", now);
  const system = createDirNode("SYSTEM", now);

  for (const executable of [
    "NOTEPAD.EXE",
    "CALC.EXE",
    "FM.EXE",
    "PAINT.EXE",
    "TERMINAL.EXE",
  ]) {
    system.children.set(
      executable.toLowerCase(),
      createTextFileNode(executable, "", now),
    );
  }

  const docs = createDirNode("DOCS", now);
  docs.children.set(
    "readme.txt",
    createTextFileNode("README.TXT", "Welcome to DeskWeb 1.2.0 «Amber»", now),
  );

  deskweb.children.set("system", system);
  deskweb.children.set("docs", docs);
  root.children.set("deskweb", deskweb);
  root.children.set(
    "autoexec.bat",
    createTextFileNode("AUTOEXEC.BAT", "@echo off\n", now),
  );

  return root;
}

function serializeNode(node: VfsNode): SerializedNode {
  if (node.type === "file") {
    return {
      type: "file",
      name: node.name,
      data: encodeBase64(node.data),
      encoding: VFS_SNAPSHOT_ENCODING,
      mime: node.mime,
      size: node.size,
      mtime: node.mtime,
    };
  }
  const dir: SerializedDirNode = {
    type: "dir",
    name: node.name,
    mtime: node.mtime,
    children: Array.from(node.children.values(), serializeNode),
  };
  return dir;
}

/** Convert the live tree to the JSON-safe snapshot format. */
export function serializeVfs(root: VfsDirNode): SerializedVfs {
  return {
    format: VFS_SNAPSHOT_FORMAT,
    version: VFS_SNAPSHOT_VERSION,
    root: serializeNode(root) as SerializedDirNode,
  };
}

function parseSerializedNode(
  value: unknown,
  depth: number,
  isRoot: boolean,
  count: { value: number },
): Result<VfsNode> {
  if (!isRecord(value)) {
    return fail("E_IO", "Invalid VFS snapshot: node is not an object");
  }
  if (depth > MAX_DEPTH) {
    return fail("E_IO", "Invalid VFS snapshot: maximum depth exceeded");
  }

  count.value += 1;
  if (count.value > MAX_NODES) {
    return fail("E_IO", "Invalid VFS snapshot: too many nodes");
  }

  const name = value["name"];
  const mtime = value["mtime"];
  if (
    typeof name !== "string" ||
    typeof mtime !== "number" ||
    !Number.isFinite(mtime)
  ) {
    return fail("E_IO", "Invalid VFS snapshot: bad node metadata");
  }

  if (isRoot) {
    if (name.toLowerCase() !== "c:") {
      return fail("E_IO", "Invalid VFS snapshot: root must be C:");
    }
  } else {
    const nameError = validateName(name);
    if (nameError) {
      return fail(nameError.code, nameError.message, nameError.path);
    }
  }

  const type = value["type"];
  if (type === "file") {
    if (isRoot) {
      return fail("E_IO", "Invalid VFS snapshot: root must be a directory");
    }
    const data = value["data"];
    if (typeof data !== "string") {
      return fail("E_IO", "Invalid VFS snapshot: bad file data");
    }
    const encoding = value["encoding"];
    if (encoding !== VFS_SNAPSHOT_ENCODING) {
      return fail("E_IO", "Invalid VFS snapshot: unsupported file encoding");
    }
    const bytes = decodeBase64(data);
    if (!bytes) {
      return fail("E_IO", "Invalid VFS snapshot: bad file data");
    }
    const rawMime = value["mime"];
    const mime =
      typeof rawMime === "string" && rawMime.trim() !== ""
        ? rawMime
        : inferMimeType(name);
    return ok(createFileNode(name, bytes, mime, mtime));
  }

  if (type === "dir") {
    const children = value["children"];
    if (!Array.isArray(children)) {
      return fail("E_IO", "Invalid VFS snapshot: bad children");
    }
    const dir = createDirNode(name, mtime);
    for (const childValue of children) {
      const childRes = parseSerializedNode(childValue, depth + 1, false, count);
      if (!childRes.ok) {
        return childRes;
      }
      const key = childRes.value.name.toLowerCase();
      if (dir.children.has(key)) {
        return fail(
          "E_IO",
          "Invalid VFS snapshot: duplicate child name",
          childRes.value.name,
        );
      }
      dir.children.set(key, childRes.value);
    }
    return ok(dir);
  }

  return fail("E_IO", "Invalid VFS snapshot: unknown node type");
}

/** Transform a snapshot from one schema version to the next. */
export type VfsSnapshotMigration = (
  snapshot: Record<string, unknown>,
) => Record<string, unknown>;

const snapshotMigrations = new Map<number, VfsSnapshotMigration>();

/**
 * Register the migration from `fromVersion` to a higher version. The returned
 * function unregisters it. Migrations must bump `version` to a larger number
 * (normally `fromVersion + 1`).
 */
export function registerVfsMigration(
  fromVersion: number,
  migrate: VfsSnapshotMigration,
): () => void {
  snapshotMigrations.set(fromVersion, migrate);
  return () => {
    if (snapshotMigrations.get(fromVersion) === migrate) {
      snapshotMigrations.delete(fromVersion);
    }
  };
}

/**
 * Bring a serialized snapshot up to `targetVersion` (the current version by
 * default). Unknown, future or unmigratable versions are rejected instead of
 * being guessed at, so callers never silently lose data.
 */
export function migrateVfsSnapshot(
  value: unknown,
  targetVersion: number = VFS_SNAPSHOT_VERSION,
): Result<Record<string, unknown>> {
  if (!isRecord(value)) {
    return fail("E_IO", "Invalid VFS snapshot: not an object");
  }
  const rawVersion = value["version"];
  if (
    typeof rawVersion !== "number" ||
    !Number.isInteger(rawVersion) ||
    rawVersion < 1
  ) {
    return fail("E_IO", "Invalid VFS snapshot: unsupported version");
  }
  if (rawVersion > targetVersion) {
    return fail("E_IO", "Invalid VFS snapshot: unsupported version");
  }

  let snapshot = value;
  let version = rawVersion;
  while (version < targetVersion) {
    const migrate = snapshotMigrations.get(version);
    if (!migrate) {
      return fail(
        "E_IO",
        `Invalid VFS snapshot: no migration from version ${version}`,
      );
    }
    let next: unknown;
    try {
      next = migrate(snapshot);
    } catch {
      return fail("E_IO", "Invalid VFS snapshot: migration failed");
    }
    if (!isRecord(next)) {
      return fail("E_IO", "Invalid VFS snapshot: migration failed");
    }
    const nextVersion = next["version"];
    if (
      typeof nextVersion !== "number" ||
      !Number.isInteger(nextVersion) ||
      nextVersion <= version ||
      nextVersion > targetVersion
    ) {
      return fail("E_IO", "Invalid VFS snapshot: migration failed");
    }
    snapshot = next;
    version = nextVersion;
  }
  return ok(snapshot);
}

function migrateV1Node(node: unknown): Record<string, unknown> {
  if (!isRecord(node)) {
    throw new Error("Invalid VFS snapshot: node is not an object");
  }
  const type = node["type"];
  if (type === "file") {
    const content = node["content"];
    if (typeof content !== "string") {
      throw new Error("Invalid VFS snapshot: bad v1 file content");
    }
    const dataUrl = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i.exec(
      content.trim(),
    );
    const decoded = dataUrl ? decodeBase64(dataUrl[2] ?? "") : null;
    let bytes = encodeUtf8(content);
    let mime = TEXT_MIME;
    if (dataUrl && decoded) {
      bytes = decoded;
      mime = dataUrl[1] ?? "image/png";
    }
    return {
      type: "file",
      name: node["name"],
      data: encodeBase64(bytes),
      mime,
      size: bytes.byteLength,
      mtime: node["mtime"],
    };
  }
  if (type === "dir") {
    const children = node["children"];
    if (!Array.isArray(children)) {
      throw new Error("Invalid VFS snapshot: bad v1 children");
    }
    return {
      type: "dir",
      name: node["name"],
      mtime: node["mtime"],
      children: children.map(migrateV1Node),
    };
  }
  throw new Error("Invalid VFS snapshot: unknown v1 node type");
}

/**
 * Schema v1 → v2: file content moves from a string to bytes. Paint images
 * that were stored as base64 data URLs become real binary PNG files.
 */
export function migrateVfsV1ToV2(
  snapshot: Record<string, unknown>,
): Record<string, unknown> {
  return {
    version: 2,
    root: migrateV1Node(snapshot["root"]),
  };
}

registerVfsMigration(1, migrateVfsV1ToV2);

function migrateV2Node(node: unknown): Record<string, unknown> {
  if (!isRecord(node)) {
    throw new Error("Invalid VFS snapshot: node is not an object");
  }
  const type = node["type"];
  const name = node["name"];
  const mtime = node["mtime"];
  if (
    typeof name !== "string" ||
    typeof mtime !== "number" ||
    !Number.isFinite(mtime)
  ) {
    throw new Error("Invalid VFS snapshot: bad node metadata");
  }
  if (type === "file") {
    const data = node["data"];
    if (typeof data !== "string") {
      throw new Error("Invalid VFS snapshot: bad v2 file data");
    }
    const bytes = decodeBase64(data);
    if (!bytes) {
      throw new Error("Invalid VFS snapshot: bad v2 file data");
    }
    const rawMime = node["mime"];
    const mime =
      typeof rawMime === "string" && rawMime.trim() !== ""
        ? rawMime
        : inferMimeType(name);
    return {
      type: "file",
      name,
      encoding: VFS_SNAPSHOT_ENCODING,
      data: encodeBase64(bytes),
      mime,
      size: bytes.byteLength,
      mtime,
    };
  }
  if (type === "dir") {
    const children = node["children"];
    if (!Array.isArray(children)) {
      throw new Error("Invalid VFS snapshot: bad v2 children");
    }
    return {
      type: "dir",
      name,
      mtime,
      children: children.map(migrateV2Node),
    };
  }
  throw new Error("Invalid VFS snapshot: unknown v2 node type");
}

/**
 * Schema v2 → v3: the snapshot becomes self-describing (format + explicit
 * base64 encoding) and byte sizes are recalculated from the decoded data.
 */
export function migrateVfsV2ToV3(
  snapshot: Record<string, unknown>,
): Record<string, unknown> {
  return {
    format: VFS_SNAPSHOT_FORMAT,
    version: 3,
    root: migrateV2Node(snapshot["root"]),
  };
}

registerVfsMigration(2, migrateVfsV2ToV3);

/** Validate and revive a serialized snapshot, migrating older schemas. */
export function deserializeVfs(value: unknown): Result<VfsDirNode> {
  const migrated = migrateVfsSnapshot(value, VFS_SNAPSHOT_VERSION);
  if (!migrated.ok) {
    return migrated;
  }
  if (migrated.value["format"] !== VFS_SNAPSHOT_FORMAT) {
    return fail("E_IO", "Invalid VFS snapshot: unsupported format");
  }
  const root = parseSerializedNode(migrated.value["root"], 0, true, {
    value: 0,
  });
  if (!root.ok) {
    return root;
  }
  if (root.value.type !== "dir") {
    return fail("E_IO", "Invalid VFS snapshot: root must be a directory");
  }
  return ok(root.value);
}

function countNodes(node: VfsNode): number {
  if (node.type === "file") {
    return 1;
  }
  let total = 1;
  for (const child of node.children.values()) {
    total += countNodes(child);
  }
  return total;
}

function countFiles(node: VfsNode): number {
  if (node.type === "file") {
    return 1;
  }
  let total = 0;
  for (const child of node.children.values()) {
    total += countFiles(child);
  }
  return total;
}

/** Deepest descendant level relative to this node (files are one level below). */
function maxSubtreeDepth(node: VfsNode): number {
  if (node.type === "file") {
    return 0;
  }
  let max = 0;
  for (const child of node.children.values()) {
    max = Math.max(max, 1 + maxSubtreeDepth(child));
  }
  return max;
}

function reportTransferProgress(
  options: VfsTransferOptions | undefined,
  progress: { completed: number; total: number; path: string },
): void {
  try {
    options?.onProgress?.(progress);
  } catch (error) {
    console.warn(
      `[vfs] onProgress callback failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function yieldTask(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Shared tree implementation. MemoryVfs uses it directly; IndexedDbVfs
 * extends it with asynchronous persistence.
 */
export abstract class BaseVfs implements Vfs {
  protected root: VfsDirNode;

  protected constructor(root: VfsDirNode) {
    this.root = root;
  }

  /** Hook for persistent backends, called after every successful mutation. */
  protected onMutation(): void {
    // MemoryVfs has nothing to persist.
  }

  protected markChanged(): void {
    this.onMutation();
  }

  protected async safe<T>(
    operation: () => Result<T> | Promise<Result<T>>,
  ): Promise<Result<T>> {
    try {
      return await operation();
    } catch (error) {
      return fail(
        "E_IO",
        `VFS operation failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private resolveAbsolute(input: string): Result<ResolvedPath> {
    let normalized = input;
    if (input.includes("/")) {
      console.warn(`[vfs] Forward slash normalized to backslash: ${input}`);
      normalized = input.replace(/\//g, "\\");
    }
    if (!/^[cC]:\\/.test(normalized)) {
      return fail("E_INVALID_PATH", `Invalid path: ${input}`, input);
    }

    const rawSegments: string[] = [];
    for (const segment of normalized.slice(3).split("\\")) {
      if (segment === "" || segment === ".") {
        continue;
      }
      if (segment === "..") {
        if (rawSegments.length === 0) {
          return fail("E_PATH_ESCAPE", "Cannot go above root", input);
        }
        rawSegments.pop();
        continue;
      }
      rawSegments.push(segment);
    }

    for (const segment of rawSegments) {
      const nameError = validateName(segment);
      if (nameError) {
        return { ok: false, error: nameError };
      }
    }

    const segments = rawSegments.map((segment) => segment.toLowerCase());
    return ok({
      path: pathFromSegments(segments),
      segments,
      displayName:
        rawSegments.length > 0
          ? rawSegments[rawSegments.length - 1]
          : undefined,
    });
  }

  private getNode(resolved: ResolvedPath): Result<VfsNode> {
    let current: VfsNode = this.root;
    for (const segment of resolved.segments) {
      if (current.type !== "dir") {
        return fail("E_NOT_A_DIR", "Not a directory", resolved.path);
      }
      const next = current.children.get(segment);
      if (!next) {
        return fail(
          "E_NOT_FOUND",
          "File or directory not found",
          resolved.path,
        );
      }
      current = next;
    }
    return ok(current);
  }

  private getParent(resolved: ResolvedPath): Result<ParentInfo> {
    if (resolved.segments.length === 0) {
      return fail("E_INVALID_PATH", "Root has no parent", resolved.path);
    }
    const parentSegments = resolved.segments.slice(0, -1);
    const parentPath = pathFromSegments(parentSegments);
    const parentRes = this.getNode({
      path: parentPath,
      segments: parentSegments,
      displayName: undefined,
    });
    if (!parentRes.ok) {
      return { ok: false, error: parentRes.error };
    }
    if (parentRes.value.type !== "dir") {
      return fail("E_NOT_A_DIR", "Not a directory", parentPath);
    }

    const key = resolved.segments[resolved.segments.length - 1] ?? "";
    return ok({
      parent: parentRes.value,
      parentPath,
      key,
      displayName: resolved.displayName ?? key,
    });
  }

  private nodeBudgetAllows(additional = 1): boolean {
    return countNodes(this.root) + additional <= MAX_NODES;
  }

  private planTarget(
    source: VfsFileNode,
    dst: ResolvedPath,
  ): Result<TargetPlan> {
    let target = dst;
    const dstNodeRes = this.getNode(dst);
    if (dstNodeRes.ok) {
      if (dstNodeRes.value.type === "dir") {
        const key = source.name.toLowerCase();
        target = {
          path: pathFromSegments([...dst.segments, key]),
          segments: [...dst.segments, key],
          displayName: source.name,
        };
      }
    } else if (dstNodeRes.error.code !== "E_NOT_FOUND") {
      return { ok: false, error: dstNodeRes.error };
    }

    if (target.segments.length > MAX_DEPTH) {
      return fail("E_IO", "Maximum depth exceeded", target.path);
    }

    const parentRes = this.getParent(target);
    if (!parentRes.ok) {
      return parentRes;
    }

    const existing = parentRes.value.parent.children.get(parentRes.value.key);
    if (existing && existing.type === "dir") {
      return fail("E_IS_A_DIR", "Is a directory", target.path);
    }

    return ok({
      targetPath: target.path,
      targetSegments: target.segments,
      parent: parentRes.value.parent,
      key: parentRes.value.key,
      existing,
      displayName: existing?.name ?? parentRes.value.displayName,
    });
  }

  private removeFromParent(resolved: ResolvedPath): boolean {
    const parentRes = this.getParent(resolved);
    if (!parentRes.ok) {
      return false;
    }
    return parentRes.value.parent.children.delete(parentRes.value.key);
  }

  readFile(path: string): Promise<Result<string>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const nodeRes = this.getNode(resolvedRes.value);
      if (!nodeRes.ok) {
        return nodeRes;
      }
      if (nodeRes.value.type === "dir") {
        return fail("E_IS_A_DIR", "Is a directory", resolvedRes.value.path);
      }
      return ok(decodeUtf8(nodeRes.value.data));
    });
  }

  readBinary(path: string): Promise<Result<ArrayBuffer>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const nodeRes = this.getNode(resolvedRes.value);
      if (!nodeRes.ok) {
        return nodeRes;
      }
      if (nodeRes.value.type === "dir") {
        return fail("E_IS_A_DIR", "Is a directory", resolvedRes.value.path);
      }
      const copy = nodeRes.value.data.slice();
      return ok(copy.buffer as ArrayBuffer);
    });
  }

  readBlob(path: string): Promise<Result<Blob>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const nodeRes = this.getNode(resolvedRes.value);
      if (!nodeRes.ok) {
        return nodeRes;
      }
      if (nodeRes.value.type === "dir") {
        return fail("E_IS_A_DIR", "Is a directory", resolvedRes.value.path);
      }
      const bytes = nodeRes.value.data.slice();
      return ok(bytesToBlob(bytes, nodeRes.value.mime));
    });
  }

  exists(path: string): Promise<Result<boolean>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const nodeRes = this.getNode(resolvedRes.value);
      if (nodeRes.ok) {
        return ok(true);
      }
      if (
        nodeRes.error.code === "E_NOT_FOUND" ||
        nodeRes.error.code === "E_NOT_A_DIR"
      ) {
        return ok(false);
      }
      return nodeRes;
    });
  }

  stat(path: string): Promise<Result<Stat>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const resolved = resolvedRes.value;
      if (resolved.segments.length === 0) {
        return ok({
          type: "dir",
          name: "c:",
          size: 0,
          mtime: this.root.mtime,
          path: ROOT_PATH,
        });
      }
      const nodeRes = this.getNode(resolved);
      if (!nodeRes.ok) {
        return nodeRes;
      }
      const node = nodeRes.value;
      return ok({
        type: node.type,
        name: node.name,
        size: node.type === "file" ? node.size : 0,
        mtime: node.mtime,
        path: resolved.path,
      });
    });
  }

  ls(path: string): Promise<Result<DirEntry[]>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const nodeRes = this.getNode(resolvedRes.value);
      if (!nodeRes.ok) {
        return nodeRes;
      }
      if (nodeRes.value.type === "file") {
        return fail("E_NOT_A_DIR", "Not a directory", resolvedRes.value.path);
      }

      const isRoot = resolvedRes.value.segments.length === 0;
      const entries: DirEntry[] = Array.from(
        nodeRes.value.children.values(),
        (child) => ({
          name: child.name,
          type: child.type,
          size: child.type === "file" ? child.size : 0,
          mtime: child.mtime,
        }),
      ).filter(
        (entry) =>
          !(
            isRoot &&
            (entry.name.toLowerCase() === RECYCLE_DIR_NAME ||
              entry.name.toLowerCase() === HISTORY_DIR_NAME)
          ),
      );
      entries.sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === "dir" ? -1 : 1;
        }
        const aName = a.name.toLowerCase();
        const bName = b.name.toLowerCase();
        if (aName < bName) return -1;
        if (aName > bName) return 1;
        if (a.name < b.name) return -1;
        if (a.name > b.name) return 1;
        return 0;
      });
      return ok(entries);
    });
  }

  writeFile(path: string, content: string): Promise<Result<void>> {
    return this.safe(() =>
      this.writeData(path, encodeUtf8(content), TEXT_MIME),
    );
  }

  writeBinary(
    path: string,
    content: ArrayBuffer | Uint8Array | Blob,
    options?: { mime?: string },
  ): Promise<Result<void>> {
    return this.safe(async () => {
      let bytes: Uint8Array;
      let mime = options?.mime?.trim();
      if (isBlob(content)) {
        bytes = new Uint8Array(await content.arrayBuffer());
        if (!mime) {
          mime = content.type;
        }
      } else if (isArrayBuffer(content)) {
        bytes = new Uint8Array(content.slice(0));
      } else if (ArrayBuffer.isView(content)) {
        const view = new Uint8Array(
          content.buffer,
          content.byteOffset,
          content.byteLength,
        );
        bytes = view.slice();
      } else {
        return fail("E_IO", "Unsupported binary content", path);
      }
      return this.writeData(path, bytes, mime || inferMimeType(path));
    });
  }

  private writeData(
    path: string,
    data: Uint8Array,
    mime: string,
  ): Result<void> {
    const resolvedRes = this.resolveAbsolute(path);
    if (!resolvedRes.ok) {
      return resolvedRes;
    }
    const resolved = resolvedRes.value;
    if (resolved.segments.length === 0) {
      return fail("E_IS_A_DIR", "Is a directory", resolved.path);
    }
    const size = data.byteLength;

    const parentRes = this.getParent(resolved);
    if (!parentRes.ok) {
      return parentRes;
    }
    const parentInfo = parentRes.value;
    const existing = parentInfo.parent.children.get(parentInfo.key);
    const now = Date.now();

    if (existing) {
      if (existing.type === "dir") {
        return fail("E_IS_A_DIR", "Is a directory", resolved.path);
      }
      recordHistoryInRoot(this.root, resolved.path, existing, "overwrite", now);
      existing.data = data;
      existing.mime = mime;
      existing.size = size;
      existing.mtime = now;
      parentInfo.parent.mtime = now;
      this.markChanged();
      return ok(undefined);
    }

    if (resolved.segments.length > MAX_DEPTH) {
      return fail("E_IO", "Maximum depth exceeded", resolved.path);
    }
    if (!this.nodeBudgetAllows()) {
      return fail("E_IO", "Maximum number of nodes exceeded", resolved.path);
    }

    parentInfo.parent.children.set(
      parentInfo.key,
      createFileNode(parentInfo.displayName, data, mime, now),
    );
    parentInfo.parent.mtime = now;
    this.markChanged();
    return ok(undefined);
  }

  mkdir(path: string): Promise<Result<void>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const resolved = resolvedRes.value;
      if (resolved.segments.length === 0) {
        return fail("E_ALREADY_EXISTS", "Already exists", resolved.path);
      }

      const parentRes = this.getParent(resolved);
      if (!parentRes.ok) {
        return parentRes;
      }
      const parentInfo = parentRes.value;
      if (parentInfo.parent.children.has(parentInfo.key)) {
        return fail("E_ALREADY_EXISTS", "Already exists", resolved.path);
      }
      if (resolved.segments.length > MAX_DEPTH) {
        return fail("E_IO", "Maximum depth exceeded", resolved.path);
      }
      if (!this.nodeBudgetAllows()) {
        return fail("E_IO", "Maximum number of nodes exceeded", resolved.path);
      }

      const now = Date.now();
      parentInfo.parent.children.set(
        parentInfo.key,
        createDirNode(parentInfo.displayName, now),
      );
      parentInfo.parent.mtime = now;
      this.markChanged();
      return ok(undefined);
    });
  }

  rm(path: string, opts?: { recursive?: boolean }): Promise<Result<void>> {
    return this.safe(() => {
      const resolvedRes = this.resolveAbsolute(path);
      if (!resolvedRes.ok) {
        return resolvedRes;
      }
      const resolved = resolvedRes.value;
      if (resolved.segments.length === 0) {
        return fail("E_READ_ONLY", "Cannot remove root", ROOT_PATH);
      }

      const nodeRes = this.getNode(resolved);
      if (!nodeRes.ok) {
        return nodeRes;
      }
      if (
        nodeRes.value.type === "dir" &&
        nodeRes.value.children.size > 0 &&
        !opts?.recursive
      ) {
        return fail("E_NOT_EMPTY", "Directory not empty", resolved.path);
      }
      if (nodeRes.value.type === "file") {
        recordHistoryInRoot(
          this.root,
          resolved.path,
          nodeRes.value,
          "delete",
          Date.now(),
        );
      } else if (opts?.recursive) {
        this.recordTreeHistory(resolved.path, nodeRes.value);
      }

      const parentRes = this.getParent(resolved);
      if (!parentRes.ok) {
        return parentRes;
      }
      parentRes.value.parent.children.delete(parentRes.value.key);
      parentRes.value.parent.mtime = Date.now();
      this.markChanged();
      return ok(undefined);
    });
  }

  copy(
    src: string,
    dst: string,
    options?: VfsTransferOptions,
  ): Promise<Result<void>> {
    return this.safe(async () => {
      if (options?.signal?.aborted) {
        return fail("E_ABORTED", "Operation cancelled", src);
      }
      const srcRes = this.resolveAbsolute(src);
      if (!srcRes.ok) {
        return srcRes;
      }
      const dstRes = this.resolveAbsolute(dst);
      if (!dstRes.ok) {
        return dstRes;
      }

      const srcNodeRes = this.getNode(srcRes.value);
      if (!srcNodeRes.ok) {
        return srcNodeRes;
      }
      if (srcNodeRes.value.type === "dir") {
        return this.transferDirectory(
          "copy",
          srcRes.value,
          dstRes.value,
          srcNodeRes.value,
          options,
        );
      }

      const planRes = this.planTarget(srcNodeRes.value, dstRes.value);
      if (!planRes.ok) {
        return planRes;
      }
      const plan = planRes.value;
      if (plan.targetPath === srcRes.value.path) {
        return ok(undefined);
      }
      if (!plan.existing && !this.nodeBudgetAllows()) {
        return fail(
          "E_IO",
          "Maximum number of nodes exceeded",
          plan.targetPath,
        );
      }
      reportTransferProgress(options, {
        completed: 0,
        total: 1,
        path: plan.targetPath,
      });
      if (options?.signal?.aborted) {
        return fail("E_ABORTED", "Operation cancelled", plan.targetPath);
      }

      const now = Date.now();
      if (plan.existing && plan.existing.type === "file") {
        recordHistoryInRoot(
          this.root,
          plan.targetPath,
          plan.existing,
          "overwrite",
          now,
        );
      }
      plan.parent.children.set(
        plan.key,
        createFileNode(
          plan.displayName,
          srcNodeRes.value.data.slice(),
          srcNodeRes.value.mime,
          now,
        ),
      );
      plan.parent.mtime = now;
      this.markChanged();
      reportTransferProgress(options, {
        completed: 1,
        total: 1,
        path: plan.targetPath,
      });
      return ok(undefined);
    });
  }

  move(
    src: string,
    dst: string,
    options?: VfsTransferOptions,
  ): Promise<Result<void>> {
    return this.safe(async () => {
      if (options?.signal?.aborted) {
        return fail("E_ABORTED", "Operation cancelled", src);
      }
      const srcRes = this.resolveAbsolute(src);
      if (!srcRes.ok) {
        return srcRes;
      }
      const dstRes = this.resolveAbsolute(dst);
      if (!dstRes.ok) {
        return dstRes;
      }

      const srcNodeRes = this.getNode(srcRes.value);
      if (!srcNodeRes.ok) {
        return srcNodeRes;
      }
      if (srcNodeRes.value.type === "dir") {
        return this.transferDirectory(
          "move",
          srcRes.value,
          dstRes.value,
          srcNodeRes.value,
          options,
        );
      }

      const planRes = this.planTarget(srcNodeRes.value, dstRes.value);
      if (!planRes.ok) {
        return planRes;
      }
      const plan = planRes.value;
      if (plan.targetPath === srcRes.value.path) {
        return ok(undefined);
      }
      if (!plan.existing && !this.nodeBudgetAllows()) {
        return fail(
          "E_IO",
          "Maximum number of nodes exceeded",
          plan.targetPath,
        );
      }
      reportTransferProgress(options, {
        completed: 0,
        total: 1,
        path: plan.targetPath,
      });
      if (options?.signal?.aborted) {
        return fail("E_ABORTED", "Operation cancelled", plan.targetPath);
      }

      const now = Date.now();
      if (plan.existing && plan.existing.type === "file") {
        recordHistoryInRoot(
          this.root,
          plan.targetPath,
          plan.existing,
          "overwrite",
          now,
        );
      }
      plan.parent.children.set(
        plan.key,
        createFileNode(
          plan.displayName,
          srcNodeRes.value.data.slice(),
          srcNodeRes.value.mime,
          now,
        ),
      );
      plan.parent.mtime = now;
      if (!this.removeFromParent(srcRes.value)) {
        return fail("E_IO", "Failed to remove source", srcRes.value.path);
      }
      this.markChanged();
      reportTransferProgress(options, {
        completed: 1,
        total: 1,
        path: plan.targetPath,
      });
      return ok(undefined);
    });
  }

  private async transferDirectory(
    mode: "copy" | "move",
    src: ResolvedPath,
    dst: ResolvedPath,
    source: VfsDirNode,
    options?: VfsTransferOptions,
  ): Promise<Result<void>> {
    if (options?.signal?.aborted) {
      return fail("E_ABORTED", "Operation cancelled", src.path);
    }
    if (src.segments.length === 0) {
      return fail(
        mode === "copy" ? "E_INVALID_PATH" : "E_READ_ONLY",
        `Cannot ${mode} the root directory`,
        src.path,
      );
    }
    const dstNodeRes = this.getNode(dst);
    if (!dstNodeRes.ok && dstNodeRes.error.code !== "E_NOT_FOUND") {
      return dstNodeRes;
    }
    let target = dst;
    if (dstNodeRes.ok && dstNodeRes.value.type === "dir") {
      const key = source.name.toLowerCase();
      target = {
        path: pathFromSegments([...dst.segments, key]),
        segments: [...dst.segments, key],
        displayName: source.name,
      };
    }
    if (target.path === src.path) {
      return ok(undefined);
    }
    if (target.path.startsWith(`${src.path}\\`)) {
      return fail(
        "E_INVALID_PATH",
        "Cannot copy or move a directory into itself",
        target.path,
      );
    }
    const existingRes = this.getNode(target);
    if (existingRes.ok) {
      return fail(
        existingRes.value.type === "dir" ? "E_ALREADY_EXISTS" : "E_IS_A_DIR",
        existingRes.value.type === "dir"
          ? "Destination directory already exists"
          : "Is a directory",
        target.path,
      );
    }
    if (existingRes.error.code !== "E_NOT_FOUND") {
      return existingRes;
    }
    if (target.segments.length + maxSubtreeDepth(source) > MAX_DEPTH) {
      return fail("E_IO", "Maximum depth exceeded", target.path);
    }
    if (!this.nodeBudgetAllows(countNodes(source))) {
      return fail("E_IO", "Maximum number of nodes exceeded", target.path);
    }
    const initialParent = this.getParent(target);
    if (!initialParent.ok) {
      return initialParent;
    }

    const total = countFiles(source);
    let completed = 0;
    let sinceYield = 0;
    reportTransferProgress(options, {
      completed: 0,
      total,
      path: target.path,
    });
    if (options?.signal?.aborted) {
      return fail("E_ABORTED", "Operation cancelled", target.path);
    }

    const cloneDirectory = async (
      original: VfsDirNode,
      name: string,
      targetPath: string,
    ): Promise<VfsDirNode | null> => {
      const directory = createDirNode(name, Date.now());
      for (const child of original.children.values()) {
        if (options?.signal?.aborted) {
          return null;
        }
        const key = child.name.toLowerCase();
        const childTargetPath = `${targetPath}\\${key}`;
        if (child.type === "dir") {
          const cloned = await cloneDirectory(
            child,
            child.name,
            childTargetPath,
          );
          if (cloned === null) {
            return null;
          }
          directory.children.set(key, cloned);
          continue;
        }
        directory.children.set(
          key,
          createFileNode(
            child.name,
            child.data.slice(),
            child.mime,
            Date.now(),
          ),
        );
        completed += 1;
        reportTransferProgress(options, {
          completed,
          total,
          path: childTargetPath,
        });
        if (options?.signal?.aborted) {
          return null;
        }
        if (options?.signal) {
          sinceYield += 1;
          if (sinceYield >= 8) {
            sinceYield = 0;
            await yieldTask();
            if (options.signal.aborted) {
              return null;
            }
          }
        }
      }
      return directory;
    };

    const built = await cloneDirectory(
      source,
      target.displayName ?? source.name,
      target.path,
    );
    if (built === null || options?.signal?.aborted) {
      return fail("E_ABORTED", "Operation cancelled", target.path);
    }
    const sourceNow = this.getNode(src);
    if (!sourceNow.ok || sourceNow.value !== source) {
      return fail(
        "E_NOT_FOUND",
        "Source changed during the operation",
        src.path,
      );
    }
    const targetNow = this.getNode(target);
    if (targetNow.ok) {
      return fail(
        "E_ALREADY_EXISTS",
        "Destination appeared during the operation",
        target.path,
      );
    }
    if (targetNow.error.code !== "E_NOT_FOUND") {
      return targetNow;
    }
    const parentNow = this.getParent(target);
    if (!parentNow.ok) {
      return parentNow;
    }

    parentNow.value.parent.children.set(parentNow.value.key, built);
    parentNow.value.parent.mtime = Date.now();
    if (mode === "move") {
      const sourceParent = this.getParent(src);
      if (
        !sourceParent.ok ||
        sourceParent.value.parent.children.get(sourceParent.value.key) !==
          source
      ) {
        parentNow.value.parent.children.delete(parentNow.value.key);
        return fail(
          "E_NOT_FOUND",
          "Source changed during the operation",
          src.path,
        );
      }
      sourceParent.value.parent.children.delete(sourceParent.value.key);
      sourceParent.value.parent.mtime = Date.now();
    }
    this.markChanged();
    return ok(undefined);
  }

  private recordTreeHistory(path: string, node: VfsNode): void {
    if (node.type === "file") {
      recordHistoryInRoot(this.root, path, node, "delete", Date.now());
      return;
    }
    for (const [key, child] of node.children) {
      this.recordTreeHistory(`${path}\\${key}`, child);
    }
  }

  normalize(input: string, cwd: string): Result<string> {
    try {
      return normalizePathResult(input, cwd);
    } catch (error) {
      return fail(
        "E_IO",
        `Path normalization failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  exportJson(): Promise<Result<string>> {
    return this.safe(() =>
      ok(JSON.stringify(serializeVfs(this.root), null, 2)),
    );
  }

  importJson(json: string): Promise<Result<void>> {
    return this.safe(() => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(json);
      } catch {
        return fail("E_IO", "Invalid VFS JSON");
      }
      const result = deserializeVfs(parsed);
      if (!result.ok) {
        return result;
      }
      this.root = result.value;
      this.markChanged();
      return ok(undefined);
    });
  }

  clear(): Promise<Result<void>> {
    return this.safe(() => {
      this.root = createDirNode("c:", Date.now());
      this.markChanged();
      return ok(undefined);
    });
  }
}

/** Volatile filesystem used for tests and as a fallback when IDB is unavailable. */
export class MemoryVfs extends BaseVfs {
  constructor() {
    super(createSeedTree());
  }
}
