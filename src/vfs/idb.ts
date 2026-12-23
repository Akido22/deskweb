import { openDB, type IDBPDatabase } from "idb";
import {
  BaseVfs,
  createDirNode,
  createFileNode,
  createSeedTree,
  deserializeVfs,
} from "./memory";
import { inferMimeType, isArrayBuffer, isBlob } from "./binary";
import type { VfsDirNode, VfsNode } from "./types";

const DEFAULT_DB_NAME = "deskweb";
const DB_VERSION = 2;
const STORE_NAME = "fs";
const BLOB_STORE_NAME = "blobs";
const ROOT_KEY = "root";
const MANIFEST_KIND = "deskweb.vfs.idb";
const MANIFEST_VERSION = 2;
const DEFAULT_DEBOUNCE_MS = 200;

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
  version: typeof MANIFEST_VERSION;
  root: StoredDirNode;
}

export interface IndexedDbVfsOptions {
  /** IndexedDB database name (useful for tests). */
  dbName?: string;
  /** Debounce window before the tree is written, 200 ms by default. */
  debounceMs?: number;
}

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

function isStoredManifest(value: unknown): value is StoredManifest {
  return (
    isRecord(value) &&
    value["kind"] === MANIFEST_KIND &&
    value["version"] === MANIFEST_VERSION &&
    isRecord(value["root"])
  );
}

async function valueToBytes(value: unknown): Promise<Uint8Array | null> {
  if (isBlob(value)) {
    return new Uint8Array(await value.arrayBuffer());
  }
  if (isArrayBuffer(value)) {
    return new Uint8Array(value.slice(0));
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    ).slice();
  }
  return null;
}

/** Turn the live tree into a blob-free manifest plus a blob map. */
function buildStored(root: VfsDirNode): {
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
      root: serialize(root) as StoredDirNode,
    },
    blobs,
  };
}

/** Revive a manifest, loading every file's bytes from the blob store. */
async function hydrateNode(
  db: IDBPDatabase,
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
      const parsed = await hydrateNode(db, child, depth + 1);
      if (!parsed) {
        return null;
      }
      dir.children.set(parsed.name.toLowerCase(), parsed);
    }
    return dir;
  }
  if (type === "file") {
    const blobId = value["blobId"];
    if (typeof blobId !== "string") {
      return null;
    }
    const bytes = await valueToBytes(await db.get(BLOB_STORE_NAME, blobId));
    if (!bytes) {
      return null;
    }
    const rawMime = value["mime"];
    const mime =
      typeof rawMime === "string" && rawMime.trim() !== ""
        ? rawMime
        : inferMimeType(name);
    return createFileNode(name, bytes, mime, mtime);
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
  private readonly debounceMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;
  private persistQueue: Promise<void> = Promise.resolve();

  private constructor(root: VfsDirNode, db: IDBPDatabase, debounceMs: number) {
    super(root);
    this.db = db;
    this.debounceMs = debounceMs;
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

    const db = await openDB(dbName, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
        if (!database.objectStoreNames.contains(BLOB_STORE_NAME)) {
          database.createObjectStore(BLOB_STORE_NAME);
        }
      },
    });

    try {
      const stored: unknown = await db.get(STORE_NAME, ROOT_KEY);
      let root: VfsDirNode;
      let needsRewrite = false;
      if (stored === undefined) {
        root = createSeedTree();
      } else if (isStoredManifest(stored)) {
        const restored = await hydrateNode(db, stored.root, 0);
        if (restored && restored.type === "dir") {
          root = restored;
        } else {
          console.warn(
            "[vfs] Stored VFS manifest is invalid; seeding a new tree.",
          );
          root = createSeedTree();
        }
      } else {
        const parsed = deserializeVfs(stored);
        if (parsed.ok) {
          root = parsed.value;
          needsRewrite = true;
        } else {
          console.warn(
            `[vfs] Stored VFS tree is invalid (${parsed.error.message}); seeding a new tree.`,
          );
          root = createSeedTree();
        }
      }
      const instance = new IndexedDbVfs(root, db, debounceMs);
      if (needsRewrite) {
        await instance.flush();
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
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.persist();
    }, this.debounceMs);
  }

  private persist(): Promise<void> {
    this.persistQueue = this.persistQueue.then(async () => {
      try {
        await this.writeSnapshot();
      } catch (error) {
        console.warn(
          `[vfs] Failed to persist VFS: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    });
    return this.persistQueue;
  }

  private async writeSnapshot(): Promise<void> {
    if (this.disposed) {
      return;
    }
    const { manifest, blobs } = buildStored(this.root);
    const transaction = this.db.transaction(
      [STORE_NAME, BLOB_STORE_NAME],
      "readwrite",
    );
    await transaction.objectStore(STORE_NAME).put(manifest, ROOT_KEY);
    const blobStore = transaction.objectStore(BLOB_STORE_NAME);
    for (const [blobId, blob] of blobs) {
      await blobStore.put(blob, blobId);
    }
    const existingKeys = await blobStore.getAllKeys();
    for (const key of existingKeys) {
      if (!blobs.has(String(key))) {
        await blobStore.delete(key);
      }
    }
    await transaction.done;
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
    await this.flush();
    this.disposed = true;
    this.db.close();
  }
}
