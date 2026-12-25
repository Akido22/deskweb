import type { IDBPDatabase } from "idb";
import { isArrayBuffer, isBlob } from "./binary";

/** Where the VFS keeps the bytes referenced by its IndexedDB manifest. */
export type BlobStoreKind = "opfs" | "indexeddb";

/**
 * Byte storage used by the persistent VFS. The manifest lives in IndexedDB;
 * only file contents are stored here so OPFS and IndexedDB are interchangeable.
 */
export interface BlobStore {
  readonly kind: BlobStoreKind;
  put(id: string, data: ArrayBuffer): Promise<void>;
  get(id: string): Promise<ArrayBuffer | null>;
  delete(id: string): Promise<void>;
  list(): Promise<string[]>;
}

const BLOB_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** Blob ids double as OPFS file names, so only a strict portable subset is allowed. */
export function isValidBlobId(id: string): boolean {
  return BLOB_ID_PATTERN.test(id);
}

export function assertBlobId(id: string): void {
  if (!isValidBlobId(id)) {
    throw new Error(`Invalid VFS blob id: ${JSON.stringify(id)}`);
  }
}

/** Convert an IndexedDB value to an owned ArrayBuffer (or null when unsupported). */
export async function toArrayBuffer(
  value: unknown,
): Promise<ArrayBuffer | null> {
  if (isArrayBuffer(value)) {
    return value.slice(0);
  }
  if (isBlob(value)) {
    return value.arrayBuffer();
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    ).slice().buffer as ArrayBuffer;
  }
  return null;
}

/** IndexedDB-backed blob store: the pre-1.2 VFS layout, also used as fallback. */
export class IndexedDbBlobStore implements BlobStore {
  readonly kind = "indexeddb" as const;

  constructor(
    private readonly db: IDBPDatabase,
    private readonly storeName = "blobs",
  ) {}

  async put(id: string, data: ArrayBuffer): Promise<void> {
    assertBlobId(id);
    await this.db.put(this.storeName, data.slice(0), id);
  }

  async get(id: string): Promise<ArrayBuffer | null> {
    assertBlobId(id);
    return toArrayBuffer(await this.db.get(this.storeName, id));
  }

  async delete(id: string): Promise<void> {
    assertBlobId(id);
    await this.db.delete(this.storeName, id);
  }

  async list(): Promise<string[]> {
    const keys = await this.db.getAllKeys(this.storeName);
    return keys.map(String).filter(isValidBlobId);
  }
}
