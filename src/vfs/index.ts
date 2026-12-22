/**
 * Public VFS API: types, path helpers and both backends.
 */

export {
  normalizePath,
  normalizePathResult,
  MAX_DEPTH,
  MAX_FILE_BYTES,
  MAX_NAME_LENGTH,
  MAX_NODES,
  RECYCLE_DIR_NAME,
  RECYCLE_ROOT_PATH,
  ROOT_PATH,
  VFS_SNAPSHOT_VERSION,
  VfsOperationError,
} from "./types";
export type {
  DirEntry,
  Result,
  SerializedDirNode,
  SerializedFileNode,
  SerializedNode,
  SerializedVfs,
  Stat,
  Vfs,
  VfsDirNode,
  VfsError,
  VfsErrorCode,
  VfsFileNode,
  VfsNode,
} from "./types";
export {
  MemoryVfs,
  deserializeVfs,
  migrateVfsSnapshot,
  registerVfsMigration,
  serializeVfs,
} from "./memory";
export type { VfsSnapshotMigration } from "./memory";
export { IndexedDbVfs } from "./idb";
export type { IndexedDbVfsOptions } from "./idb";
