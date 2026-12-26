/**
 * DeskWeb VFS — public types, path normalization and shared limits.
 * All filesystem operations are exposed through the `Vfs` interface.
 */

export type Result<T, E = VfsError> =
  { ok: true; value: T } | { ok: false; error: E };

export type VfsErrorCode =
  | "E_NOT_FOUND"
  | "E_ALREADY_EXISTS"
  | "E_NOT_A_DIR"
  | "E_IS_A_DIR"
  | "E_NOT_EMPTY"
  | "E_INVALID_NAME"
  | "E_INVALID_PATH"
  | "E_PATH_ESCAPE"
  | "E_IO"
  | "E_READ_ONLY"
  | "E_ABORTED"
  | "E_QUOTA";

export interface VfsError {
  code: VfsErrorCode;
  message: string;
  path?: string;
}

export interface Stat {
  type: "file" | "dir";
  name: string;
  size: number;
  mtime: number;
  path: string;
}

export interface DirEntry {
  name: string;
  type: "file" | "dir";
  size: number;
  mtime: number;
}

export interface VfsTransferProgress {
  completed: number;
  total: number;
  path: string;
}

export interface VfsTransferOptions {
  signal?: AbortSignal;
  onProgress?: (progress: VfsTransferProgress) => void;
}

export interface Vfs {
  readFile(path: string): Promise<Result<string>>;
  /** Read a file as bytes, regardless of its MIME type. */
  readBinary(path: string): Promise<Result<ArrayBuffer>>;
  /** Read a file as a Blob carrying the stored MIME type. */
  readBlob(path: string): Promise<Result<Blob>>;
  exists(path: string): Promise<Result<boolean>>;
  stat(path: string): Promise<Result<Stat>>;
  ls(path: string): Promise<Result<DirEntry[]>>;

  writeFile(path: string, content: string): Promise<Result<void>>;
  writeBinary(
    path: string,
    content: ArrayBuffer | Uint8Array | Blob,
    options?: { mime?: string },
  ): Promise<Result<void>>;
  mkdir(path: string): Promise<Result<void>>;
  rm(path: string, opts?: { recursive?: boolean }): Promise<Result<void>>;
  copy(
    src: string,
    dst: string,
    options?: VfsTransferOptions,
  ): Promise<Result<void>>;
  move(
    src: string,
    dst: string,
    options?: VfsTransferOptions,
  ): Promise<Result<void>>;

  normalize(input: string, cwd: string): Result<string>;
  exportJson(): Promise<Result<string>>;
  importJson(json: string): Promise<Result<void>>;
  clear(): Promise<Result<void>>;
}

/** In-memory tree node for a regular file. */
export interface VfsFileNode {
  type: "file";
  name: string;
  /** Binary content; text files store their UTF-8 bytes here too. */
  data: Uint8Array;
  mime: string;
  size: number;
  mtime: number;
}

/** In-memory tree node for a directory. Map keys are always lowercase. */
export interface VfsDirNode {
  type: "dir";
  name: string;
  children: Map<string, VfsNode>;
  mtime: number;
}

export type VfsNode = VfsFileNode | VfsDirNode;

/**
 * Current serialized snapshot version. Bump it together with a migration
 * registered via `registerVfsMigration` so older snapshots keep loading.
 */
export const VFS_SNAPSHOT_VERSION = 3;
/** Identifies a self-contained VFS backup/export document. */
export const VFS_SNAPSHOT_FORMAT = "deskweb.vfs";
/** Encoding of serialized file bytes in v3 snapshots. */
export const VFS_SNAPSHOT_ENCODING = "base64";

/** Serialized representation used by exportJson/importJson and IndexedDB. */
export interface SerializedVfs {
  format: typeof VFS_SNAPSHOT_FORMAT;
  version: typeof VFS_SNAPSHOT_VERSION;
  root: SerializedDirNode;
}

export interface SerializedDirNode {
  type: "dir";
  name: string;
  mtime: number;
  children: SerializedNode[];
}

export interface SerializedFileNode {
  type: "file";
  name: string;
  /** Base64-encoded bytes. */
  data: string;
  encoding: typeof VFS_SNAPSHOT_ENCODING;
  mime: string;
  size: number;
  mtime: number;
}

export type SerializedNode = SerializedDirNode | SerializedFileNode;

export const ROOT_PATH = "c:\\";
/** Service directory holding Recycle Bin items; hidden from normal listings. */
export const RECYCLE_DIR_NAME = ".deskweb-recycle";
export const RECYCLE_ROOT_PATH = `c:\\${RECYCLE_DIR_NAME}`;
export const MAX_NAME_LENGTH = 64;
export const MAX_DEPTH = 16;
export const MAX_NODES = 1000;

const NAME_PATTERN = /^[A-Za-z0-9_.\- ]+$/;
const encoder = new TextEncoder();

/** Create a successful Result. */
export function ok<T>(value: T): Result<T, VfsError> {
  return { ok: true, value };
}

/** Create a failed Result with an English diagnostic message. */
export function fail<T = never>(
  code: VfsErrorCode,
  message: string,
  path?: string,
): Result<T, VfsError> {
  const error: VfsError = { code, message };
  if (path !== undefined) {
    error.path = path;
  }
  return { ok: false, error };
}

/** Thrown only by the pure `normalizePath` helper; Vfs methods return Result. */
export class VfsOperationError extends Error {
  readonly vfsError: VfsError;

  constructor(error: VfsError) {
    super(error.message);
    this.name = "VfsOperationError";
    this.vfsError = error;
  }
}

/** Return a validation error for a single name, or null when valid. */
export function validateName(name: string): VfsError | null {
  if (name.length === 0) {
    return { code: "E_INVALID_NAME", message: "Name is empty", path: name };
  }
  if (name.length > MAX_NAME_LENGTH) {
    return {
      code: "E_INVALID_NAME",
      message: "Name is too long",
      path: name,
    };
  }
  if (name === "." || name === "..") {
    return {
      code: "E_INVALID_NAME",
      message: "Reserved name",
      path: name,
    };
  }
  if (!NAME_PATTERN.test(name)) {
    return {
      code: "E_INVALID_NAME",
      message: "Invalid name",
      path: name,
    };
  }
  return null;
}

/** UTF-8 byte length helper (file sizes themselves come from stored bytes). */
export function byteLength(content: string): number {
  return encoder.encode(content).length;
}

/**
 * Non-throwing path normalization used by Vfs.normalize.
 * Forward slashes are accepted with a warning, as allowed by VFS_SPEC §3.
 */
export function normalizePathResult(
  input: string,
  cwd: string,
): Result<string> {
  try {
    let normalizedInput = input;
    let normalizedCwd = cwd;

    if (input.includes("/") || cwd.includes("/")) {
      console.warn(
        `[vfs] Forward slash normalized to backslash: ${input || cwd}`,
      );
      normalizedInput = input.replace(/\//g, "\\");
      normalizedCwd = cwd.replace(/\//g, "\\");
    }

    if (!/^[cC]:\\/.test(normalizedCwd)) {
      return fail("E_INVALID_PATH", `Invalid current directory: ${cwd}`, cwd);
    }

    let combined: string;
    if (/^[cC]:\\/.test(normalizedInput)) {
      combined = normalizedInput;
    } else if (/^[cC]:/.test(normalizedInput)) {
      return fail("E_INVALID_PATH", `Invalid path: ${input}`, input);
    } else {
      combined = normalizedCwd.endsWith("\\")
        ? `${normalizedCwd}${normalizedInput}`
        : `${normalizedCwd}\\${normalizedInput}`;
    }

    const rest = combined.slice(3);
    const stack: string[] = [];

    for (const segment of rest.split("\\")) {
      if (segment === "" || segment === ".") {
        continue;
      }
      if (segment === "..") {
        if (stack.length === 0) {
          return fail("E_PATH_ESCAPE", "Cannot go above root", input);
        }
        stack.pop();
        continue;
      }
      stack.push(segment.toLowerCase());
    }

    return ok(stack.length === 0 ? ROOT_PATH : `c:\\${stack.join("\\")}`);
  } catch (error) {
    return fail(
      "E_IO",
      `Path normalization failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/**
 * Public path-normalization helper required by VFS_SPEC §3.
 * Throws VfsOperationError for invalid/escaping paths; callers that need
 * Result semantics should use Vfs.normalize or normalizePathResult.
 */
export function normalizePath(input: string, cwd: string): string {
  const result = normalizePathResult(input, cwd);
  if (!result.ok) {
    throw new VfsOperationError(result.error);
  }
  return result.value;
}
