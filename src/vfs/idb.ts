import { openDB, type IDBPDatabase } from "idb";
import {
  BaseVfs,
  createSeedTree,
  deserializeVfs,
  serializeVfs,
} from "./memory";
import type { VfsDirNode } from "./types";

const DEFAULT_DB_NAME = "deskweb";
const STORE_NAME = "fs";
const ROOT_KEY = "root";
const DEFAULT_DEBOUNCE_MS = 200;

export interface IndexedDbVfsOptions {
  /** IndexedDB database name (useful for tests). */
  dbName?: string;
  /** Debounce window before the tree is written, 200 ms by default. */
  debounceMs?: number;
}

/**
 * Persistent VFS backend. The whole tree is stored in the `fs` object store
 * under the `root` key. Writes are debounced; `flush()` forces a write.
 */
export class IndexedDbVfs extends BaseVfs {
  private readonly db: IDBPDatabase;
  private readonly debounceMs: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  private constructor(
    root: VfsDirNode,
    db: IDBPDatabase,
    debounceMs: number,
  ) {
    super(root);
    this.db = db;
    this.debounceMs = debounceMs;
  }

  /**
   * Open the database, load the saved tree, or seed a new one when absent.
   * Rejects if IndexedDB itself is unavailable; the boot layer falls back
   * to MemoryVfs in that case.
   */
  static async create(
    options: IndexedDbVfsOptions = {},
  ): Promise<IndexedDbVfs> {
    const dbName = options.dbName ?? DEFAULT_DB_NAME;
    const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;

    const db = await openDB(dbName, 1, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME);
        }
      },
    });

    try {
      const stored: unknown = await db.get(STORE_NAME, ROOT_KEY);
      let root: VfsDirNode;
      if (stored === undefined) {
        root = createSeedTree();
      } else {
        const parsed = deserializeVfs(stored);
        if (parsed.ok) {
          root = parsed.value;
        } else {
          console.warn(
            `[vfs] Stored VFS tree is invalid (${parsed.error.message}); seeding a new tree.`,
          );
          root = createSeedTree();
        }
      }
      return new IndexedDbVfs(root, db, debounceMs);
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

  private async persist(): Promise<void> {
    if (this.disposed) {
      return;
    }
    try {
      await this.db.put(STORE_NAME, serializeVfs(this.root), ROOT_KEY);
    } catch (error) {
      console.warn(
        `[vfs] Failed to persist VFS: ${error instanceof Error ? error.message : String(error)}`,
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
    await this.flush();
    this.disposed = true;
    this.db.close();
  }
}
