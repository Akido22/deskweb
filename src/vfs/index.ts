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
  VFS_SNAPSHOT_ENCODING,
  VFS_SNAPSHOT_FORMAT,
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
  VfsTransferOptions,
  VfsTransferProgress,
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
  migrateVfsV2ToV3,
  registerVfsMigration,
  serializeVfs,
} from "./memory";
export type { VfsSnapshotMigration } from "./memory";
export { IndexedDbVfs, VFS_MIGRATION_BACKUP_KIND } from "./idb";
export type { IndexedDbVfsOptions, VfsPersistenceWarning } from "./idb";
export type { VfsMigrationBackup } from "./idb";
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
