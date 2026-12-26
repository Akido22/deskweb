import { openDB, type IDBPDatabase } from "idb";
import {
  BaseVfs,
  createDirNode,
  createFileNode,
  createSeedTree,
  deserializeVfs,
  serializeVfs,
} from "./memory";
import { inferMimeType } from "./binary";
import {
  IndexedDbBlobStore,
  isValidBlobId,
  type BlobStore,
  type BlobStoreKind,
} from "./blob-store";
import { createOpfsBlobStore } from "./opfs-blob-store";
import {
  fail,
  VFS_SNAPSHOT_VERSION,
  type Result,
  type VfsDirNode,
  type VfsNode,
  type VfsTransferOptions,
} from "./types";

const DEFAULT_DB_NAME = "deskweb";
const DB_VERSION = 3;
const STORE_NAME = "fs";
const BLOB_STORE_NAME = "blobs";
const BACKUP_STORE_NAME = "backups";
const ROOT_KEY = "root";
const MANIFEST_KIND = "deskweb.vfs.idb";
const MANIFEST_VERSION = 3;
export const VFS_MIGRATION_BACKUP_KIND = "deskweb.vfs.migration-backup";
const DEFAULT_DEBOUNCE_MS = 200;
const PENDING_KEY_PREFIX = "deskweb.vfs.pending.";
const MAX_PENDING_SNAPSHOT_CHARS = 2_000_000;

interface StoredFileNode {
  type: "file";
  name: string;
  mime: string;
  size: number;
  mtime: number;
  blobId: string;
}

interface StoredDirNode {
  type: "dir";
  name: string;
  mtime: number;
  children: StoredNode[];
}

type StoredNode = StoredFileNode | StoredDirNode;

interface StoredManifest {
  kind: typeof MANIFEST_KIND;
  /** v2 is the pre-v3 manifest layout; it is rewritten after a backup. */
  version: 2 | 3;
  /** Missing on pre-1.2 manifests: those blobs always live in IndexedDB. */
  blobStore?: BlobStoreKind;
  root: StoredDirNode;
}

/** Self-contained copy written before an automatic VFS migration/rewrite. */
export interface VfsMigrationBackup {
  id?: number;
  kind: typeof VFS_MIGRATION_BACKUP_KIND;
  createdAt: number;
  source: "manifest" | "snapshot";
  fromVersion: number;
  /** Original old snapshot for snapshot migrations, or inline v3 data for manifests. */
  snapshot: unknown;
}

export interface IndexedDbVfsOptions {
  /** IndexedDB database name (useful for tests). */
  dbName?: string;
  /** Debounce window before the tree is written, 200 ms by default. */
  debounceMs?: number;
  /**
   * Called when saved data is damaged or persistence fails, so the host can
   * show a user-visible notice instead of only logging.
   */
  onWarning?: (warning: VfsPersistenceWarning) => void;
}

/** Storage problems reported by the IndexedDB backend. */
export type VfsPersistenceWarning =
  | { kind: "corrupted"; message: string }
  | { kind: "persist-error"; message: string };

let blobSequence = 0;

function nextBlobId(): string {
  blobSequence += 1;
  return `blob-${Date.now().toString(36)}-${blobSequence.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function pendingKeyFor(dbName: string): string {
  return `${PENDING_KEY_PREFIX}${dbName}`;
}

function readPendingSnapshot(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function removePendingSnapshot(key: string): void {
  try {
    globalThis.localStorage?.removeItem(key);
  } catch {
    // Storage unavailable: nothing to clean up.
  }
}

function isStoredManifest(value: unknown): value is StoredManifest {
  if (!isRecord(value)) {
    return false;
  }
  const version = value["version"];
  const blobStore = value["blobStore"];
  return (
    value["kind"] === MANIFEST_KIND &&
    (version === 2 || version === 3) &&
    (blobStore === undefined ||
      blobStore === "opfs" ||
      blobStore === "indexeddb") &&
    (version === 2 || blobStore !== undefined) &&
    isRecord(value["root"])
  );
}

function snapshotVersionOf(value: unknown): number | null {
  if (!isRecord(value)) {
    return null;
  }
  const version = value["version"];
  return typeof version === "number" &&
    Number.isInteger(version) &&
    version >= 1
    ? version
    : null;
}

function makeMigrationBackup(
  source: VfsMigrationBackup["source"],
  fromVersion: number,
  snapshot: unknown,
): Omit<VfsMigrationBackup, "id"> {
  return {
    kind: VFS_MIGRATION_BACKUP_KIND,
    createdAt: Date.now(),
    source,
    fromVersion,
    snapshot,
  };
}

function isQuotaFailure(error: unknown): boolean {
  const name =
    typeof error === "object" && error !== null && "name" in error
      ? String((error as { name?: unknown }).name)
      : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    name === "QuotaExceededError" ||
    /quota|storage.*full|disk.*full/i.test(message)
  );
}

/** Turn the live tree into a blob-free manifest plus a blob map. */
function buildStored(
  root: VfsDirNode,
  blobStore: BlobStoreKind,
): {
  manifest: StoredManifest;
  blobs: Map<string, ArrayBuffer>;
} {
  const blobs = new Map<string, ArrayBuffer>();
  const serialize = (node: VfsNode): StoredNode => {
    if (node.type === "dir") {
      return {
        type: "dir",
        name: node.name,
        mtime: node.mtime,
        children: Array.from(node.children.values(), serialize),
      };
    }
    const blobId = nextBlobId();
    blobs.set(blobId, node.data.slice().buffer as ArrayBuffer);
    return {
      type: "file",
      name: node.name,
      mime: node.mime,
      size: node.size,
      mtime: node.mtime,
      blobId,
    };
  };
  return {
    manifest: {
      kind: MANIFEST_KIND,
      version: MANIFEST_VERSION,
      blobStore,
      root: serialize(root) as StoredDirNode,
    },
    blobs,
  };
}

/** Revive a manifest, loading every file's bytes from the blob store. */
async function hydrateNode(
  blobStore: BlobStore,
  value: unknown,
  depth: number,
): Promise<VfsNode | null> {
  if (!isRecord(value) || depth > 16) {
    return null;
  }
  const name = value["name"];
  const mtime = value["mtime"];
  if (
    typeof name !== "string" ||
    typeof mtime !== "number" ||
    !Number.isFinite(mtime)
  ) {
    return null;
  }
  const type = value["type"];
  if (type === "dir") {
    const children = value["children"];
    if (!Array.isArray(children)) {
      return null;
    }
    const dir = createDirNode(name, mtime);
    for (const child of children) {
      const parsed = await hydrateNode(blobStore, child, depth + 1);
      if (!parsed) {
        return null;
      }
      dir.children.set(parsed.name.toLowerCase(), parsed);
    }
    return dir;
  }
  if (type === "file") {
    const blobId = value["blobId"];
    if (typeof blobId !== "string" || !isValidBlobId(blobId)) {
      return null;
    }
    const bytes = await blobStore.get(blobId);
    if (!bytes) {
      return null;
    }
    const rawMime = value["mime"];
    const mime =
      typeof rawMime === "string" && rawMime.trim() !== ""
        ? rawMime
        : inferMimeType(name);
    return createFileNode(name, new Uint8Array(bytes), mime, mtime);
  }
  return null;
}

/**
 * Persistent VFS backend. The tree lives in the `fs` store as a manifest
 * whose file nodes reference blobs in the separate `blobs` store. Writes are
 * debounced; `flush()` forces a write.
 */
export class IndexedDbVfs extends BaseVfs {
  private readonly db: IDBPDatabase;
  private readonly blobStore: BlobStore;
  private readonly debounceMs: number;
  private readonly pendingKey: string;
  private readonly onWarning?: (warning: VfsPersistenceWarning) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private persistQueue: Promise<void> = Promise.resolve();
  private mutationVersion = 0;
  private persistedVersion = 0;
  private pendingVersion: number | null = null;

  private constructor(
    root: VfsDirNode,
    db: IDBPDatabase,
    blobStore: BlobStore,
    debounceMs: number,
    dbName: string,
    onWarning?: (warning: VfsPersistenceWarning) => void,
  ) {
    super(root);
    this.db = db;
    this.blobStore = blobStore;
    this.debounceMs = debounceMs;
    this.pendingKey = pendingKeyFor(dbName);
    this.onWarning = onWarning;
  }

  override copy(
    src: string,
    dst: string,
    options?: VfsTransferOptions,
  ): Promise<Result<void>> {
    return this.runPersistedTransfer(() => super.copy(src, dst, options), dst);
  }

  override move(
    src: string,
    dst: string,
    options?: VfsTransferOptions,
  ): Promise<Result<void>> {
    return this.runPersistedTransfer(() => super.move(src, dst, options), dst);
  }

  /**
   * Copy/move are reported as success only after flush commits to storage. A
   * quota/persist failure restores both the in-memory tree and the persistent
   * snapshot, so partially copied data is never presented as a successful
   * operation; flush() has already emitted the persist-error warning.
   */
  private async runPersistedTransfer(
    operation: () => Promise<Result<void>>,
    dst: string,
  ): Promise<Result<void>> {
    const before = serializeVfs(this.root);
    const result = await operation();
    if (!result.ok) {
      return result;
    }
    try {
      await this.flush();
      return result;
    } catch (error) {
      const restored = deserializeVfs(before);
      if (restored.ok) {
        this.root = restored.value;
        try {
          await this.flush();
        } catch {
          // The original failure is reported by the first flush.
        }
      }
      return isQuotaFailure(error)
        ? fail(
            "E_QUOTA",
            "Storage quota exceeded; copied or moved files were rolled back",
            dst,
          )
        : fail(
            "E_IO",
            `Could not persist the copied or moved files: ${
              error instanceof Error ? error.message : String(error)
            }`,
            dst,
          );
    }
  }

  /**
   * Open the database, load the saved tree, or seed a new one when absent.
   * Older snapshots (v1 strings, v2 JSON) are migrated and rewritten into the
   * manifest + blob-store layout on first open.
   */
  static async create(
    options: IndexedDbVfsOptions = {},
  ): Promise<IndexedDbVfs> {
    const dbName = options.dbName ?? DEFAULT_DB_NAME;
    const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
    const pendingKey = pendingKeyFor(dbName);

    const db = await openDB(dbName, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
        if (!database.objectStoreNames.contains(BLOB_STORE_NAME)) {
          database.createObjectStore(BLOB_STORE_NAME);
        }
        if (!database.objectStoreNames.contains(BACKUP_STORE_NAME)) {
          database.createObjectStore(BACKUP_STORE_NAME, {
            autoIncrement: true,
          });
        }
      },
    });

    try {
      const warn = (warning: VfsPersistenceWarning): void => {
        try {
          options.onWarning?.(warning);
        } catch (error) {
          console.error(
            `[vfs] onWarning callback failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      };

      // OPFS is preferred; a missing or denied API falls back to the legacy
      // IndexedDB blob store without changing the manifest layout.
      const blobStore: BlobStore =
        (await createOpfsBlobStore(dbName)) ?? new IndexedDbBlobStore(db);
      let root: VfsDirNode | null = null;
      let needsRewrite = false;
      let restoredFromPending = false;
      let migrationBackup: Omit<VfsMigrationBackup, "id"> | null = null;

      // A synchronous pagehide snapshot wins over IndexedDB: it was written
      // when the previous page could not wait for the debounced write.
      const pendingRaw = readPendingSnapshot(pendingKey);
      if (pendingRaw !== null) {
        let parsedPending: unknown = null;
        try {
          parsedPending = JSON.parse(pendingRaw);
        } catch {
          parsedPending = null;
        }
        const pendingVersion = snapshotVersionOf(parsedPending);
        const parsed = deserializeVfs(parsedPending);
        if (parsed.ok) {
          root = parsed.value;
          needsRewrite = true;
          restoredFromPending = true;
          if (
            pendingVersion !== null &&
            pendingVersion < VFS_SNAPSHOT_VERSION
          ) {
            migrationBackup = makeMigrationBackup(
              "snapshot",
              pendingVersion,
              parsedPending,
            );
          }
        } else {
          console.warn(
            "[vfs] Ignoring an invalid pending snapshot; loading IndexedDB data.",
          );
          removePendingSnapshot(pendingKey);
        }
      }

      if (!root) {
        const stored: unknown = await db.get(STORE_NAME, ROOT_KEY);
        if (stored === undefined) {
          root = createSeedTree();
        } else if (isStoredManifest(stored)) {
          const expectedStore: BlobStoreKind = stored.blobStore ?? "indexeddb";
          if (expectedStore === "opfs" && blobStore.kind !== "opfs") {
            // Never seed over a filesystem whose bytes are temporarily
            // unreachable: leave the manifest intact for a later OPFS session.
            throw new Error(
              "OPFS blob storage is unavailable; the existing filesystem was left untouched.",
            );
          }
          const sourceStore: BlobStore =
            expectedStore === blobStore.kind
              ? blobStore
              : new IndexedDbBlobStore(db);
          const restored = await hydrateNode(sourceStore, stored.root, 0);
          if (restored && restored.type === "dir") {
            root = restored;
            needsRewrite =
              stored.version < MANIFEST_VERSION ||
              expectedStore !== blobStore.kind;
            if (needsRewrite) {
              // A manifest backup is self-contained: the old blob store may be
              // replaced or emptied as part of this migration.
              migrationBackup = makeMigrationBackup(
                "manifest",
                stored.version,
                serializeVfs(restored),
              );
            }
          } else {
            console.warn(
              "[vfs] Stored VFS manifest is invalid; seeding a new tree.",
            );
            warn({
              kind: "corrupted",
              message:
                "Saved filesystem data was damaged and could not be restored.",
            });
            root = createSeedTree();
            needsRewrite = true;
          }
        } else {
          const rawVersion = snapshotVersionOf(stored);
          const parsed = deserializeVfs(stored);
          if (parsed.ok) {
            root = parsed.value;
            needsRewrite = true;
            if (rawVersion !== null && rawVersion < VFS_SNAPSHOT_VERSION) {
              migrationBackup = makeMigrationBackup(
                "snapshot",
                rawVersion,
                stored,
              );
            }
          } else {
            console.warn(
              `[vfs] Stored VFS tree is invalid (${parsed.error.message}); seeding a new tree.`,
            );
            warn({
              kind: "corrupted",
              message:
                "Saved filesystem data was damaged and could not be restored.",
            });
            root = createSeedTree();
            needsRewrite = true;
          }
        }
      }

      const instance = new IndexedDbVfs(
        root,
        db,
        blobStore,
        debounceMs,
        dbName,
        options.onWarning,
      );
      if (needsRewrite) {
        if (migrationBackup !== null) {
          try {
            await db.add(BACKUP_STORE_NAME, migrationBackup);
          } catch (error) {
            // No migrated data may be written without a safety copy. The old
            // manifest/snapshot remains in place for the next startup.
            throw new Error(
              `Could not back up the VFS before migration: ${
                error instanceof Error ? error.message : String(error)
              }`,
              { cause: error },
            );
          }
        }
        try {
          await instance.flush();
          if (restoredFromPending) {
            removePendingSnapshot(pendingKey);
          }
        } catch {
          // persist() already reported the warning; keep the recovered tree in
          // memory instead of failing startup.
        }
      }
      return instance;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  protected override onMutation(): void {
    if (this.disposed) {
      return;
    }
    this.mutationVersion += 1;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.persist().catch(() => undefined);
    }, this.debounceMs);
  }

  private reportPersistFailure(error: unknown): void {
    const message = `Failed to save the filesystem: ${
      error instanceof Error ? error.message : String(error)
    }`;
    console.warn(`[vfs] ${message}`);
    try {
      this.onWarning?.({ kind: "persist-error", message });
    } catch (callbackError) {
      console.error(
        `[vfs] onWarning callback failed: ${callbackError instanceof Error ? callbackError.message : String(callbackError)}`,
      );
    }
  }

  private persist(): Promise<void> {
    const run = this.persistQueue.then(async () => {
      try {
        await this.writeSnapshot();
      } catch (error) {
        this.reportPersistFailure(error);
        throw error;
      }
    });
    // Keep the queue alive for the next write, but return the real promise so
    // flush()/restore callers can surface the failure.
    this.persistQueue = run.catch(() => undefined);
    return run;
  }

  private async writeSnapshot(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const version = this.mutationVersion;
    const { manifest, blobs } = buildStored(this.root, this.blobStore.kind);
    const written: string[] = [];
    try {
      // Write new blobs first, then publish the manifest. A failed manifest
      // write leaves the previous manifest and blobs fully intact.
      for (const [blobId, blob] of blobs) {
        await this.blobStore.put(blobId, blob);
        written.push(blobId);
      }
      await this.db.put(STORE_NAME, manifest, ROOT_KEY);
    } catch (error) {
      for (const blobId of written) {
        try {
          await this.blobStore.delete(blobId);
        } catch {
          // Best-effort cleanup; the old manifest is still the committed state.
        }
      }
      throw error;
    }
    if (version > this.persistedVersion) {
      this.persistedVersion = version;
    }
    try {
      const existingKeys = await this.blobStore.list();
      for (const key of existingKeys) {
        if (!blobs.has(key)) {
          await this.blobStore.delete(key);
        }
      }
    } catch (error) {
      // The new snapshot is already committed; stale blobs only waste space.
      console.warn(
        `[vfs] Could not remove old blobs: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    if (this.blobStore.kind === "opfs") {
      try {
        // The manifest now points at OPFS. Pre-1.2 bytes (and bytes left by an
        // earlier IndexedDB fallback) are unreachable, so reclaim their space.
        const legacyStore = new IndexedDbBlobStore(this.db);
        for (const key of await legacyStore.list()) {
          await legacyStore.delete(key);
        }
      } catch (error) {
        console.warn(
          `[vfs] Could not remove legacy IndexedDB blobs: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    if (this.pendingVersion !== null && this.pendingVersion <= version) {
      removePendingSnapshot(this.pendingKey);
      this.pendingVersion = null;
    }
  }

  /**
   * Synchronously park unsaved changes in localStorage so an immediate reload
   * or tab close cannot lose them while the IndexedDB write is still pending.
   * The next create() restores this snapshot, writes it to IndexedDB and
   * removes the pending key. Filesystems larger than the localStorage budget
   * skip the mirror and rely on the asynchronous flush.
   */
  flushSync(): void {
    if (this.disposed || this.mutationVersion <= this.persistedVersion) {
      return;
    }
    let serialized: string;
    try {
      serialized = JSON.stringify(serializeVfs(this.root));
    } catch (error) {
      console.warn(
        `[vfs] Could not prepare the pending snapshot: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return;
    }
    if (serialized.length > MAX_PENDING_SNAPSHOT_CHARS) {
      console.warn(
        `[vfs] Pending VFS snapshot is too large for localStorage (${serialized.length} chars); relying on the IndexedDB flush.`,
      );
      return;
    }
    try {
      globalThis.localStorage?.setItem(this.pendingKey, serialized);
      this.pendingVersion = this.mutationVersion;
    } catch (error) {
      console.warn(
        `[vfs] Could not park the pending VFS snapshot in localStorage: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  /** Immediately write the current tree, bypassing the debounce window. */
  async flush(): Promise<void> {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    await this.persist();
  }

  /** Flush pending changes and close the database connection. */
  async dispose(): Promise<void> {
    if (this.disposed) {
      return;
    }
    try {
      await this.flush();
    } finally {
      this.disposed = true;
      this.db.close();
    }
  }
}
