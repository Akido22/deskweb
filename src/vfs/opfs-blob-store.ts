import { assertBlobId, isValidBlobId, type BlobStore } from "./blob-store";

const OPFS_ROOT_DIR = "deskweb";

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "NotFoundError"
  );
}

/** True when the runtime exposes the asynchronous OPFS entry point. */
export function isOpfsSupported(): boolean {
  try {
    return (
      typeof navigator !== "undefined" &&
      typeof navigator.storage?.getDirectory === "function"
    );
  } catch {
    return false;
  }
}

/**
 * Stable, injective and file-name-safe directory name for one VFS database.
 * Base64url keeps profiles (and test databases) in separate OPFS subtrees.
 */
function scopeName(dbName: string): string {
  const bytes = new TextEncoder().encode(dbName);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const encoded = btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `vfs-${encoded}`;
}

/** OPFS blob store rooted in navigator.storage.getDirectory()/deskweb/<scope>. */
export class OpfsBlobStore implements BlobStore {
  readonly kind = "opfs" as const;

  constructor(private readonly directory: FileSystemDirectoryHandle) {}

  async put(id: string, data: ArrayBuffer): Promise<void> {
    assertBlobId(id);
    const handle = await this.directory.getFileHandle(id, { create: true });
    let writable: FileSystemWritableFileStream | null = null;
    try {
      writable = await handle.createWritable();
      await writable.write(data.slice(0));
      await writable.close();
      writable = null;
    } catch (error) {
      if (writable !== null) {
        try {
          await writable.abort();
        } catch {
          // The original write/close error is the useful diagnostic.
        }
      }
      throw error;
    }
  }

  async get(id: string): Promise<ArrayBuffer | null> {
    assertBlobId(id);
    try {
      const handle = await this.directory.getFileHandle(id);
      return await (await handle.getFile()).arrayBuffer();
    } catch (error) {
      if (isNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async delete(id: string): Promise<void> {
    assertBlobId(id);
    try {
      await this.directory.removeEntry(id);
    } catch (error) {
      if (!isNotFoundError(error)) {
        throw error;
      }
    }
  }

  async list(): Promise<string[]> {
    const ids: string[] = [];
    // TypeScript's DOM lib is missing the async iteration methods that browsers
    // expose on FileSystemDirectoryHandle (keys/values/entries).
    const directory = this.directory as FileSystemDirectoryHandle & {
      keys(): AsyncIterable<string>;
    };
    for await (const name of directory.keys()) {
      if (isValidBlobId(name)) {
        ids.push(name);
      }
    }
    return ids;
  }
}

/**
 * Open the per-database OPFS blob store, or return null so the caller can use
 * IndexedDbBlobStore. Missing API is normal; denied/broken OPFS is logged.
 */
export async function createOpfsBlobStore(
  dbName: string,
): Promise<OpfsBlobStore | null> {
  if (!isOpfsSupported()) {
    return null;
  }
  try {
    const root = await navigator.storage.getDirectory();
    const deskweb = await root.getDirectoryHandle(OPFS_ROOT_DIR, {
      create: true,
    });
    const scope = await deskweb.getDirectoryHandle(scopeName(dbName), {
      create: true,
    });
    return new OpfsBlobStore(scope);
  } catch (error) {
    console.warn(
      `[vfs] OPFS unavailable; using IndexedDB blob storage: ${describeError(error)}`,
    );
    return null;
  }
}
