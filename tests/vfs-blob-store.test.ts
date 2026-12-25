import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDB } from "idb";
import {
  IndexedDbVfs,
  OpfsBlobStore,
  isOpfsSupported,
  type Result,
} from "../src/vfs";

const originalStorage = Object.getOwnPropertyDescriptor(navigator, "storage");
const created: IndexedDbVfs[] = [];
let dbSequence = 0;

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-opfs-test-${dbSequence}`;
}

function setStorage(value: unknown): void {
  Object.defineProperty(navigator, "storage", {
    configurable: true,
    value,
  });
}

function valueOf<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`);
  }
  return result.value;
}

function notFound(message = "missing"): DOMException {
  return new DOMException(message, "NotFoundError");
}

function copyBytes(source: BufferSource): Uint8Array {
  if (ArrayBuffer.isView(source)) {
    return new Uint8Array(
      source.buffer,
      source.byteOffset,
      source.byteLength,
    ).slice();
  }
  return new Uint8Array(source).slice();
}

class FakeFileHandle {
  constructor(
    private readonly directory: FakeDirectoryHandle,
    private readonly name: string,
  ) {}

  async getFile(): Promise<File> {
    const bytes = this.directory.files.get(this.name);
    if (!bytes) {
      throw notFound();
    }
    return {
      arrayBuffer: async () => bytes.slice().buffer,
    } as unknown as File;
  }

  async createWritable(): Promise<{
    write(source: BufferSource): Promise<void>;
    close(): Promise<void>;
    abort(): Promise<void>;
  }> {
    let pending = new Uint8Array(0);
    return {
      write: async (source: BufferSource) => {
        const chunk = copyBytes(source);
        const next = new Uint8Array(pending.byteLength + chunk.byteLength);
        next.set(pending);
        next.set(chunk, pending.byteLength);
        pending = next;
      },
      close: async () => {
        this.directory.files.set(this.name, pending.slice());
      },
      abort: async () => undefined,
    };
  }
}

class FakeDirectoryHandle {
  readonly directories = new Map<string, FakeDirectoryHandle>();
  readonly files = new Map<string, Uint8Array>();

  async getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FakeDirectoryHandle> {
    const existing = this.directories.get(name);
    if (existing) {
      return existing;
    }
    if (!options?.create) {
      throw notFound(`directory ${name}`);
    }
    const directory = new FakeDirectoryHandle();
    this.directories.set(name, directory);
    return directory;
  }

  async getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<FakeFileHandle> {
    if (!this.files.has(name)) {
      if (!options?.create) {
        throw notFound(`file ${name}`);
      }
      this.files.set(name, new Uint8Array(0));
    }
    return new FakeFileHandle(this, name);
  }

  async removeEntry(name: string): Promise<void> {
    if (this.files.delete(name) || this.directories.delete(name)) {
      return;
    }
    throw notFound(`entry ${name}`);
  }

  async *keys(): AsyncIterable<string> {
    for (const name of this.files.keys()) {
      yield name;
    }
  }
}

function opfsStorage(root: FakeDirectoryHandle): {
  getDirectory: () => Promise<FakeDirectoryHandle>;
} {
  return { getDirectory: async () => root };
}

async function vfsScope(
  root: FakeDirectoryHandle,
): Promise<FakeDirectoryHandle> {
  const deskweb = await root.getDirectoryHandle("deskweb");
  const scopes = [...deskweb.directories.values()];
  expect(scopes).toHaveLength(1);
  const scope = scopes[0];
  if (!scope) {
    throw new Error("OPFS VFS scope was not created");
  }
  return scope;
}

afterEach(async () => {
  for (const vfs of created) {
    await vfs.dispose();
  }
  created.length = 0;
  if (originalStorage) {
    Object.defineProperty(navigator, "storage", originalStorage);
  } else {
    Reflect.deleteProperty(navigator, "storage");
  }
});

describe("OPFS blob store", () => {
  it("round-trips blobs through OPFS and reloads an OPFS-backed VFS", async () => {
    const root = new FakeDirectoryHandle();
    setStorage(opfsStorage(root));
    expect(isOpfsSupported()).toBe(true);

    const contractDirectory = await root.getDirectoryHandle("contract", {
      create: true,
    });
    const store = new OpfsBlobStore(
      contractDirectory as unknown as FileSystemDirectoryHandle,
    );
    const payload = new Uint8Array([0, 1, 2, 250, 251, 255]).buffer;
    await store.put("blob-contract", payload);
    expect(
      Array.from(new Uint8Array(valueOfOk(await store.get("blob-contract")))),
    ).toEqual(Array.from(new Uint8Array(payload)));
    expect(await store.list()).toEqual(["blob-contract"]);
    await store.delete("blob-contract");
    expect(await store.get("blob-contract")).toBeNull();
    await expect(store.delete("blob-contract")).resolves.toBeUndefined();
    expect(await store.list()).toEqual([]);

    const dbName = nextDbName();
    const bytes = new Uint8Array([0, 128, 255, 10, 20, 30]);
    const first = await IndexedDbVfs.create({ dbName });
    created.push(first);
    expect(
      (
        await first.writeBinary("C:\\OPFS.BIN", bytes, {
          mime: "application/x-opfs-test",
        })
      ).ok,
    ).toBe(true);
    await first.flush();

    const scope = await vfsScope(root);
    expect(scope.files.size).toBeGreaterThan(0);
    const db = await openDB(dbName, 3);
    try {
      const manifest = (await db.get("fs", "root")) as {
        blobStore?: string;
      };
      expect(manifest.blobStore).toBe("opfs");
      expect(await db.getAllKeys("blobs")).toHaveLength(0);
    } finally {
      db.close();
    }

    await first.dispose();
    const second = await IndexedDbVfs.create({ dbName });
    created.push(second);
    expect(
      Array.from(
        new Uint8Array(valueOf(await second.readBinary("C:\\OPFS.BIN"))),
      ),
    ).toEqual(Array.from(bytes));

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setStorage({
      getDirectory: async () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
    await expect(IndexedDbVfs.create({ dbName })).rejects.toThrow(
      /OPFS blob storage is unavailable/,
    );
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("OPFS unavailable"),
    );
    warn.mockRestore();

    setStorage(opfsStorage(root));
    const third = await IndexedDbVfs.create({ dbName });
    created.push(third);
    expect(
      Array.from(
        new Uint8Array(valueOf(await third.readBinary("C:\\OPFS.BIN"))),
      ),
    ).toEqual(Array.from(bytes));
  });

  it("falls back to IndexedDB when OPFS is denied and migrates legacy blobs when it returns", async () => {
    const dbName = nextDbName();
    setStorage({
      getDirectory: async () => {
        throw new DOMException("denied", "SecurityError");
      },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(isOpfsSupported()).toBe(true);

    const bytes = new Uint8Array([9, 8, 7, 6, 5]);
    const fallback = await IndexedDbVfs.create({ dbName });
    created.push(fallback);
    expect(
      (
        await fallback.writeBinary("C:\\FALLBACK.BIN", bytes, {
          mime: "application/x-fallback-test",
        })
      ).ok,
    ).toBe(true);
    await fallback.flush();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("OPFS unavailable"),
    );
    warn.mockRestore();

    const db = await openDB(dbName, 3);
    try {
      const manifest = (await db.get("fs", "root")) as Record<string, unknown>;
      expect(manifest["blobStore"]).toBe("indexeddb");
      expect((await db.getAllKeys("blobs")).length).toBeGreaterThan(0);
      // Simulate a pre-1.2 manifest, which had no blobStore marker at all.
      const legacy: Record<string, unknown> = { ...manifest, version: 2 };
      delete legacy["blobStore"];
      await db.put("fs", legacy, "root");
    } finally {
      db.close();
    }
    await fallback.dispose();

    const root = new FakeDirectoryHandle();
    setStorage(opfsStorage(root));
    const migrated = await IndexedDbVfs.create({ dbName });
    created.push(migrated);
    expect(
      Array.from(
        new Uint8Array(valueOf(await migrated.readBinary("C:\\FALLBACK.BIN"))),
      ),
    ).toEqual(Array.from(bytes));

    const after = await openDB(dbName, 3);
    try {
      const manifest = (await after.get("fs", "root")) as {
        blobStore?: string;
      };
      expect(manifest.blobStore).toBe("opfs");
      expect(await after.getAllKeys("blobs")).toHaveLength(0);
    } finally {
      after.close();
    }
    expect((await vfsScope(root)).files.size).toBeGreaterThan(0);
  });
});

function valueOfOk<T>(value: T | null): T {
  if (value === null) {
    throw new Error("Expected a stored blob");
  }
  return value;
}
