/**
 * Public VFS API: types, path helpers and both backends.
 */

export {
  normalizePath,
  normalizePathResult,
  MAX_DEPTH,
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
  migrateVfsV1ToV2,
  registerVfsMigration,
  serializeVfs,
} from "./memory";
export type { VfsSnapshotMigration } from "./memory";
export { IndexedDbVfs } from "./idb";
export type { IndexedDbVfsOptions, VfsPersistenceWarning } from "./idb";
export {
  IndexedDbBlobStore,
  isValidBlobId,
  type BlobStore,
  type BlobStoreKind,
} from "./blob-store";
export {
  OpfsBlobStore,
  createOpfsBlobStore,
  isOpfsSupported,
} from "./opfs-blob-store";
