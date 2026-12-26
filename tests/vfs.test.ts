import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDB } from "idb";
import {
  IndexedDbVfs,
  MemoryVfs,
  VFS_MIGRATION_BACKUP_KIND,
  VFS_SNAPSHOT_ENCODING,
  VFS_SNAPSHOT_FORMAT,
  VFS_SNAPSHOT_VERSION,
  VfsOperationError,
  deserializeVfs,
  migrateVfsSnapshot,
  normalizePath,
  registerVfsMigration,
  type Result,
  type Vfs,
  type VfsError,
  type VfsMigrationBackup,
} from "../src/vfs";
import { encodeBase64, encodeUtf8 } from "../src/vfs/binary";

type DisposableVfs = Vfs & { dispose?: () => Promise<void> };

const createdVfs: Vfs[] = [];
let dbSequence = 0;

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-vfs-test-${dbSequence}`;
}

function valueOf<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(
      `Expected ok, got ${result.error.code}: ${result.error.message}`,
    );
  }
  return result.value;
}

function errorOf<T>(result: Result<T>): VfsError {
  if (result.ok) {
    throw new Error("Expected an error result");
  }
  return result.error;
}

interface Backend {
  name: string;
  create: () => Promise<Vfs>;
}

const backends: Backend[] = [
  {
    name: "MemoryVfs",
    create: async () => {
      const vfs = new MemoryVfs();
      createdVfs.push(vfs);
      return vfs;
    },
  },
  {
    name: "IndexedDbVfs",
    create: async () => {
      const vfs = await IndexedDbVfs.create({ dbName: nextDbName() });
      createdVfs.push(vfs);
      return vfs;
    },
  },
];

afterEach(async () => {
  for (const vfs of createdVfs) {
    const disposable = vfs as DisposableVfs;
    if (disposable.dispose) {
      await disposable.dispose();
    }
  }
  createdVfs.length = 0;
});

describe("normalizePath", () => {
  it.each([
    ["C:\\DESKWEB\\DOCS", "c:\\", "c:\\deskweb\\docs"],
    ["docs", "c:\\deskweb", "c:\\deskweb\\docs"],
    ["readme.txt", "c:\\deskweb\\docs", "c:\\deskweb\\docs\\readme.txt"],
    ["..", "c:\\deskweb\\docs", "c:\\deskweb"],
    [".\\docs\\..\\system", "c:\\deskweb", "c:\\deskweb\\system"],
    ["docs\\", "c:\\deskweb", "c:\\deskweb\\docs"],
    ["C:\\DeskWeb\\DOCS", "c:\\", "c:\\deskweb\\docs"],
    ["", "c:\\deskweb", "c:\\deskweb"],
  ])("normalizes %s from %s", (input, cwd, expected) => {
    expect(normalizePath(input, cwd)).toBe(expected);
  });

  it("rejects escaping above the root via ..", () => {
    expect(() => normalizePath("..\\..", "c:\\deskweb")).toThrow(
      VfsOperationError,
    );
    try {
      normalizePath("..\\..", "c:\\deskweb");
    } catch (error) {
      expect(error).toBeInstanceOf(VfsOperationError);
      expect((error as VfsOperationError).vfsError.code).toBe("E_PATH_ESCAPE");
    }
  });

  it("normalizes forward slashes with a warning", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(normalizePath("docs/readme.txt", "c:\\deskweb")).toBe(
      "c:\\deskweb\\docs\\readme.txt",
    );
    expect(warn).toHaveBeenCalled();
  });
});

describe.each(backends)("$name", ({ create }) => {
  it("creates the seed tree", async () => {
    const vfs = await create();
    const root = valueOf(await vfs.ls("C:\\"));
    expect(root.map((entry) => entry.name)).toEqual([
      "DESKWEB",
      "AUTOEXEC.BAT",
    ]);
    expect(valueOf(await vfs.readFile("C:\\DESKWEB\\DOCS\\README.TXT"))).toBe(
      "Welcome to DeskWeb 1.2.0 «Amber»",
    );
    expect(valueOf(await vfs.readFile("C:\\AUTOEXEC.BAT"))).toBe("@echo off\n");

    const deskweb = valueOf(await vfs.ls("C:\\DESKWEB"));
    expect(deskweb.map((entry) => entry.name)).toEqual(["DOCS", "SYSTEM"]);
  });

  it("stats the root as C: with path c:\\", async () => {
    const vfs = await create();
    expect(valueOf(await vfs.stat("C:\\"))).toMatchObject({
      type: "dir",
      name: "c:",
      size: 0,
      path: "c:\\",
    });
  });

  it("normalizes through the Vfs interface", async () => {
    const vfs = await create();
    expect(valueOf(await vfs.normalize("..\\docs", "c:\\deskweb"))).toBe(
      "c:\\docs",
    );
    expect(errorOf(await vfs.normalize("..", "c:\\")).code).toBe(
      "E_PATH_ESCAPE",
    );
  });

  it("readFile: success, E_NOT_FOUND, E_IS_A_DIR", async () => {
    const vfs = await create();
    expect(valueOf(await vfs.readFile("C:\\AUTOEXEC.BAT"))).toBe("@echo off\n");
    expect(errorOf(await vfs.readFile("C:\\missing.txt")).code).toBe(
      "E_NOT_FOUND",
    );
    expect(errorOf(await vfs.readFile("C:\\DESKWEB")).code).toBe("E_IS_A_DIR");
  });

  it("writeFile: creates, overwrites, and requires an existing parent", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\hello.txt", "one")).ok).toBe(true);
    expect(valueOf(await vfs.readFile("C:\\hello.txt"))).toBe("one");
    expect((await vfs.writeFile("C:\\hello.txt", "two")).ok).toBe(true);
    expect(valueOf(await vfs.readFile("C:\\hello.txt"))).toBe("two");
    expect(errorOf(await vfs.writeFile("C:\\NOPE\\new.txt", "x")).code).toBe(
      "E_NOT_FOUND",
    );
  });

  it("preserves the entered casing in directory listings", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\MixedCase.TXT", "x")).ok).toBe(true);
    const root = valueOf(await vfs.ls("C:\\"));
    expect(root.some((entry) => entry.name === "MixedCase.TXT")).toBe(true);
  });

  it("mkdir: creates, rejects duplicates, and validates names", async () => {
    const vfs = await create();
    expect((await vfs.mkdir("C:\\TEST")).ok).toBe(true);
    expect(valueOf(await vfs.stat("C:\\TEST")).type).toBe("dir");
    expect(errorOf(await vfs.mkdir("C:\\TEST")).code).toBe("E_ALREADY_EXISTS");
    expect(errorOf(await vfs.mkdir("C:\\bad*name")).code).toBe(
      "E_INVALID_NAME",
    );
  });

  it("rm: removes files and empty directories", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\file.txt", "x")).ok).toBe(true);
    expect((await vfs.rm("C:\\file.txt")).ok).toBe(true);
    expect(errorOf(await vfs.stat("C:\\file.txt")).code).toBe("E_NOT_FOUND");

    expect((await vfs.mkdir("C:\\EMPTY")).ok).toBe(true);
    expect((await vfs.rm("C:\\EMPTY")).ok).toBe(true);
    expect(errorOf(await vfs.stat("C:\\EMPTY")).code).toBe("E_NOT_FOUND");
  });

  it("rm: refuses non-empty directories unless recursive is set", async () => {
    const vfs = await create();
    expect((await vfs.mkdir("C:\\TREE")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\TREE\\a.txt", "x")).ok).toBe(true);
    expect(errorOf(await vfs.rm("C:\\TREE")).code).toBe("E_NOT_EMPTY");
    expect((await vfs.rm("C:\\TREE", { recursive: true })).ok).toBe(true);
    expect(errorOf(await vfs.stat("C:\\TREE")).code).toBe("E_NOT_FOUND");
  });

  it("copy: file to file, file to directory, and missing source", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\a.txt", "hello")).ok).toBe(true);
    expect((await vfs.copy("C:\\a.txt", "C:\\b.txt")).ok).toBe(true);
    expect(valueOf(await vfs.readFile("C:\\b.txt"))).toBe("hello");

    expect((await vfs.copy("C:\\a.txt", "C:\\DESKWEB\\DOCS")).ok).toBe(true);
    expect(valueOf(await vfs.readFile("C:\\DESKWEB\\DOCS\\a.txt"))).toBe(
      "hello",
    );

    expect(errorOf(await vfs.copy("C:\\missing.txt", "C:\\c.txt")).code).toBe(
      "E_NOT_FOUND",
    );
  });

  it("move: file to file, file to directory, and missing source", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\a.txt", "hello")).ok).toBe(true);
    expect((await vfs.move("C:\\a.txt", "C:\\b.txt")).ok).toBe(true);
    expect(errorOf(await vfs.stat("C:\\a.txt")).code).toBe("E_NOT_FOUND");
    expect(valueOf(await vfs.readFile("C:\\b.txt"))).toBe("hello");

    expect((await vfs.move("C:\\b.txt", "C:\\DESKWEB\\DOCS")).ok).toBe(true);
    expect(valueOf(await vfs.readFile("C:\\DESKWEB\\DOCS\\b.txt"))).toBe(
      "hello",
    );
    expect(errorOf(await vfs.stat("C:\\b.txt")).code).toBe("E_NOT_FOUND");

    expect(errorOf(await vfs.move("C:\\missing.txt", "C:\\c.txt")).code).toBe(
      "E_NOT_FOUND",
    );
  });

  it("ls: sorts directories before files and alphabetically inside groups", async () => {
    const vfs = await create();
    expect((await vfs.mkdir("C:\\SORT")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\SORT\\zdir")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\SORT\\adir")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\SORT\\beta.txt", "b")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\SORT\\Alpha.txt", "a")).ok).toBe(true);

    const entries = valueOf(await vfs.ls("C:\\SORT"));
    expect(entries.map((entry) => entry.name)).toEqual([
      "adir",
      "zdir",
      "Alpha.txt",
      "beta.txt",
    ]);
    const alpha = entries.find((entry) => entry.name === "Alpha.txt");
    expect(alpha).toMatchObject({ type: "file", size: 1 });
    const adir = entries.find((entry) => entry.name === "adir");
    expect(adir).toMatchObject({ type: "dir", size: 0 });
  });

  it("ls: returns E_NOT_A_DIR for a file", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\file.txt", "x")).ok).toBe(true);
    expect(errorOf(await vfs.ls("C:\\file.txt")).code).toBe("E_NOT_A_DIR");
  });

  it("exportJson/importJson round-trips without losses", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\a.txt", "hello «Beige»")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\DIR")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\DIR\\b.txt", "world")).ok).toBe(true);
    const exported = valueOf(await vfs.exportJson());

    const restored = await create();
    expect((await restored.importJson(exported)).ok).toBe(true);
    expect(valueOf(await restored.exportJson())).toBe(exported);
    expect(valueOf(await restored.readFile("C:\\DIR\\b.txt"))).toBe("world");
  });

  it("uses snapshot version 3, rejects unknown versions and runs migrations", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\a.txt", "hello")).ok).toBe(true);
    const snapshot = JSON.parse(valueOf(await vfs.exportJson())) as Record<
      string,
      unknown
    >;
    expect(snapshot["version"]).toBe(VFS_SNAPSHOT_VERSION);
    expect(snapshot["format"]).toBe(VFS_SNAPSHOT_FORMAT);
    expect(deserializeVfs(snapshot).ok).toBe(true);
    expect(deserializeVfs({ ...snapshot, version: 0 }).ok).toBe(false);
    expect(deserializeVfs({ ...snapshot, version: 99 }).ok).toBe(false);

    const unregister = registerVfsMigration(3, (value) => ({
      ...value,
      version: 4,
    }));
    try {
      const migrated = migrateVfsSnapshot(snapshot, 4);
      expect(migrated.ok).toBe(true);
      if (migrated.ok) {
        expect(migrated.value["version"]).toBe(4);
      }
    } finally {
      unregister();
    }
    expect(migrateVfsSnapshot(snapshot, 4).ok).toBe(false);
  });

  it("migrates v1 snapshots and turns data-URL PNG files into bytes", () => {
    const parsed = deserializeVfs({
      version: 1,
      root: {
        type: "dir",
        name: "c:",
        mtime: 1,
        children: [
          {
            type: "file",
            name: "NOTE.TXT",
            content: "hello",
            size: 5,
            mtime: 2,
          },
          {
            type: "file",
            name: "PIC.PNG",
            content: "data:image/png;base64,iVBORw0KGgo=",
            size: 26,
            mtime: 3,
          },
        ],
      },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const note = parsed.value.children.get("note.txt");
    expect(note?.type).toBe("file");
    if (note?.type === "file") {
      expect(new TextDecoder().decode(note.data)).toBe("hello");
      expect(note.mime).toBe("text/plain;charset=utf-8");
    }
    const picture = parsed.value.children.get("pic.png");
    expect(picture?.type).toBe("file");
    if (picture?.type === "file") {
      expect(Array.from(picture.data)).toEqual([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      ]);
      expect(picture.mime).toBe("image/png");
      expect(picture.size).toBe(8);
    }
  });

  it("uses UTF-8 byte lengths for file sizes", async () => {
    const vfs = await create();
    const content = "«Beige»";
    expect((await vfs.writeFile("C:\\beige.txt", content)).ok).toBe(true);
    expect(valueOf(await vfs.stat("C:\\beige.txt")).size).toBe(
      new TextEncoder().encode(content).length,
    );
  });

  it("round-trips binary files as ArrayBuffer and Blob", async () => {
    const vfs = await create();
    const bytes = new Uint8Array([0, 1, 2, 253, 254, 255]);
    expect(
      (
        await vfs.writeBinary("C:\\DATA.BIN", bytes, {
          mime: "application/x-test",
        })
      ).ok,
    ).toBe(true);
    expect(
      Array.from(new Uint8Array(valueOf(await vfs.readBinary("C:\\DATA.BIN")))),
    ).toEqual(Array.from(bytes));
    const blob = valueOf(await vfs.readBlob("C:\\DATA.BIN"));
    expect(blob.type).toBe("application/x-test");
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(
      Array.from(bytes),
    );
    expect(valueOf(await vfs.stat("C:\\DATA.BIN")).size).toBe(bytes.length);
  });

  it("no longer rejects files larger than the old 1 MiB limit", async () => {
    const vfs = await create();
    const large = new Uint8Array(1024 * 1024 + 123);
    large[0] = 0x42;
    large[large.length - 1] = 0x24;
    expect((await vfs.writeBinary("C:\\BIG.BIN", large)).ok).toBe(true);
    const roundTrip = new Uint8Array(
      valueOf(await vfs.readBinary("C:\\BIG.BIN")),
    );
    expect(roundTrip.byteLength).toBe(large.byteLength);
    expect(roundTrip[0]).toBe(0x42);
    expect(roundTrip[large.length - 1]).toBe(0x24);
  });

  it("enforces the maximum directory depth", async () => {
    const vfs = await create();
    const segments: string[] = [];
    for (let depth = 1; depth <= 16; depth += 1) {
      segments.push(`d${depth}`);
      expect((await vfs.mkdir(`C:\\${segments.join("\\")}`)).ok).toBe(true);
    }
    expect((await vfs.mkdir(`C:\\${segments.join("\\")}\\d17`)).ok).toBe(false);
  });
});

describe("VFS v3 snapshot migration", () => {
  it("migrates v2 snapshots to v3 while preserving text and binary files", () => {
    const text = "Привет, VFS 3";
    const binary = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    const v2 = {
      version: 2,
      root: {
        type: "dir",
        name: "c:",
        mtime: 1,
        children: [
          {
            type: "file",
            name: "NOTE.TXT",
            data: encodeBase64(encodeUtf8(text)),
            mime: "text/plain;charset=utf-8",
            size: 999,
            mtime: 2,
          },
          {
            type: "file",
            name: "PIX.BIN",
            data: encodeBase64(binary),
            mime: "application/x-v3-test",
            size: 1,
            mtime: 3,
          },
          {
            type: "dir",
            name: "SUB",
            mtime: 4,
            children: [
              {
                type: "file",
                name: "DEEP.TXT",
                data: encodeBase64(encodeUtf8("deep")),
                mime: "text/plain;charset=utf-8",
                size: 4,
                mtime: 5,
              },
            ],
          },
        ],
      },
    };

    const migrated = migrateVfsSnapshot(v2);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) {
      return;
    }
    expect(migrated.value["version"]).toBe(3);
    expect(migrated.value["format"]).toBe(VFS_SNAPSHOT_FORMAT);
    const migratedRoot = migrated.value["root"] as {
      children: Array<Record<string, unknown>>;
    };
    const migratedNote = migratedRoot.children.find(
      (child) => child["name"] === "NOTE.TXT",
    );
    expect(migratedNote?.["encoding"]).toBe(VFS_SNAPSHOT_ENCODING);
    expect(migratedNote?.["size"]).toBe(encodeUtf8(text).byteLength);
    expect(migrateVfsSnapshot(migrated.value)).toEqual(migrated);

    const parsed = deserializeVfs(v2);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const note = parsed.value.children.get("note.txt");
    const picture = parsed.value.children.get("pix.bin");
    const sub = parsed.value.children.get("sub");
    expect(note?.type).toBe("file");
    if (note?.type === "file") {
      expect(new TextDecoder().decode(note.data)).toBe(text);
      expect(note.mime).toBe("text/plain;charset=utf-8");
    }
    expect(picture?.type).toBe("file");
    if (picture?.type === "file") {
      expect(Array.from(picture.data)).toEqual(Array.from(binary));
      expect(picture.mime).toBe("application/x-v3-test");
    }
    expect(sub?.type).toBe("dir");
    if (sub?.type === "dir") {
      const deep = sub.children.get("deep.txt");
      expect(deep?.type).toBe("file");
      if (deep?.type === "file") {
        expect(new TextDecoder().decode(deep.data)).toBe("deep");
      }
    }
  });
});

describe("IndexedDbVfs persistence", () => {
  it("persists a tree across database instances", async () => {
    const dbName = nextDbName();
    const first = await IndexedDbVfs.create({ dbName });
    createdVfs.push(first);
    expect((await first.writeFile("C:\\persisted.txt", "saved")).ok).toBe(true);
    expect(
      (await first.writeFile("C:\\DESKWEB\\DOCS\\note.txt", "note")).ok,
    ).toBe(true);
    await first.flush();

    const second = await IndexedDbVfs.create({ dbName });
    createdVfs.push(second);
    expect(valueOf(await second.readFile("C:\\persisted.txt"))).toBe("saved");
    expect(valueOf(await second.readFile("C:\\DESKWEB\\DOCS\\note.txt"))).toBe(
      "note",
    );
  });

  it("keeps file bytes in the IndexedDB blob store", async () => {
    const dbName = nextDbName();
    const vfs = await IndexedDbVfs.create({ dbName });
    createdVfs.push(vfs);
    const bytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(
      (await vfs.writeBinary("C:\\PIC.PNG", bytes, { mime: "image/png" })).ok,
    ).toBe(true);
    await (vfs as IndexedDbVfs).flush();

    const db = await openDB(dbName, 3);
    try {
      const manifest: unknown = await db.get("fs", "root");
      expect((manifest as { kind?: string } | undefined)?.kind).toBe(
        "deskweb.vfs.idb",
      );
      const keys = await db.getAllKeys("blobs");
      expect(keys.length).toBeGreaterThan(0);
      const root = (manifest as { root: { children: unknown[] } }).root;
      const picture = (root.children as Array<Record<string, unknown>>).find(
        (child) => child["name"] === "PIC.PNG",
      );
      expect(typeof picture?.["blobId"]).toBe("string");
      const stored: unknown = await db.get(
        "blobs",
        picture?.["blobId"] as string,
      );
      expect(Object.prototype.toString.call(stored)).toBe(
        "[object ArrayBuffer]",
      );
      if (Object.prototype.toString.call(stored) === "[object ArrayBuffer]") {
        expect(Array.from(new Uint8Array(stored as ArrayBuffer))).toEqual(
          Array.from(bytes),
        );
      }
    } finally {
      db.close();
    }
  });

  it("backs up a schema v1 database snapshot and migrates it to the v3 manifest", async () => {
    const dbName = nextDbName();
    const legacy = await openDB(dbName, 1, {
      upgrade(database) {
        database.createObjectStore("fs");
      },
    });
    await legacy.put(
      "fs",
      {
        version: 1,
        root: {
          type: "dir",
          name: "c:",
          mtime: 1,
          children: [
            {
              type: "file",
              name: "KEEP.TXT",
              content: "kept",
              size: 4,
              mtime: 2,
            },
            {
              type: "file",
              name: "PIC.PNG",
              content: "data:image/png;base64,iVBORw0KGgo=",
              size: 26,
              mtime: 3,
            },
          ],
        },
      },
      "root",
    );
    legacy.close();

    const vfs = await IndexedDbVfs.create({ dbName });
    createdVfs.push(vfs);
    expect(valueOf(await vfs.readFile("C:\\KEEP.TXT"))).toBe("kept");
    expect(
      Array.from(new Uint8Array(valueOf(await vfs.readBinary("C:\\PIC.PNG")))),
    ).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    const db = await openDB(dbName, 3);
    try {
      const manifest: unknown = await db.get("fs", "root");
      expect(manifest).toMatchObject({
        kind: "deskweb.vfs.idb",
        version: 3,
        blobStore: "indexeddb",
      });
      const backups = (await db.getAll("backups")) as VfsMigrationBackup[];
      expect(backups).toHaveLength(1);
      expect(backups[0]).toMatchObject({
        kind: VFS_MIGRATION_BACKUP_KIND,
        source: "snapshot",
        fromVersion: 1,
      });
      expect(backups[0]?.snapshot).toMatchObject({ version: 1 });
    } finally {
      db.close();
    }
  });

  it("survives repeated opens after migration without touching user data", async () => {
    const dbName = nextDbName();
    const legacy = await openDB(dbName, 1, {
      upgrade(database) {
        database.createObjectStore("fs");
      },
    });
    await legacy.put(
      "fs",
      {
        version: 1,
        root: {
          type: "dir",
          name: "c:",
          mtime: 1,
          children: [
            {
              type: "file",
              name: "KEEP.TXT",
              content: "kept",
              size: 4,
              mtime: 2,
            },
          ],
        },
      },
      "root",
    );
    legacy.close();

    const first = await IndexedDbVfs.create({ dbName });
    createdVfs.push(first);
    expect(valueOf(await first.readFile("C:\\KEEP.TXT"))).toBe("kept");
    await first.dispose();

    const second = await IndexedDbVfs.create({ dbName });
    createdVfs.push(second);
    expect(valueOf(await second.readFile("C:\\KEEP.TXT"))).toBe("kept");
    await second.dispose();

    const third = await IndexedDbVfs.create({ dbName });
    createdVfs.push(third);
    expect(valueOf(await third.readFile("C:\\KEEP.TXT"))).toBe("kept");
  });

  it("backs up a v2 manifest before migrating to v3 and migrates only once", async () => {
    const dbName = nextDbName();
    const text = "legacy text";
    const binary = new Uint8Array([0, 255, 1, 254, 128]);
    const first = await IndexedDbVfs.create({ dbName });
    createdVfs.push(first);
    expect((await first.writeFile("C:\\LEGACY.TXT", text)).ok).toBe(true);
    expect(
      (
        await first.writeBinary("C:\\LEGACY.BIN", binary, {
          mime: "application/x-legacy",
        })
      ).ok,
    ).toBe(true);
    await first.flush();
    await first.dispose();

    let db = await openDB(dbName, 3);
    const current = (await db.get("fs", "root")) as Record<string, unknown>;
    const legacy: Record<string, unknown> = { ...current, version: 2 };
    delete legacy["blobStore"];
    await db.put("fs", legacy, "root");
    db.close();

    const migrated = await IndexedDbVfs.create({ dbName });
    createdVfs.push(migrated);
    db = await openDB(dbName, 3);
    try {
      expect(await db.get("fs", "root")).toMatchObject({
        kind: "deskweb.vfs.idb",
        version: 3,
        blobStore: "indexeddb",
      });
      const backups = (await db.getAll("backups")) as VfsMigrationBackup[];
      expect(backups).toHaveLength(1);
      expect(backups[0]).toMatchObject({
        kind: VFS_MIGRATION_BACKUP_KIND,
        source: "manifest",
        fromVersion: 2,
      });
      expect(backups[0]?.snapshot).toMatchObject({
        format: VFS_SNAPSHOT_FORMAT,
        version: 3,
      });
      expect(JSON.stringify(backups[0]?.snapshot)).toContain("LEGACY.BIN");
    } finally {
      db.close();
    }

    await migrated.dispose();
    const reopened = await IndexedDbVfs.create({ dbName });
    createdVfs.push(reopened);
    expect(valueOf(await reopened.readFile("C:\\LEGACY.TXT"))).toBe(text);
    expect(
      Array.from(
        new Uint8Array(valueOf(await reopened.readBinary("C:\\LEGACY.BIN"))),
      ),
    ).toEqual(Array.from(binary));
    db = await openDB(dbName, 3);
    try {
      expect(await db.count("backups")).toBe(1);
    } finally {
      db.close();
    }
  });

  it("restores a synchronous pending snapshot after an immediate reload", async () => {
    const dbName = nextDbName();
    const first = await IndexedDbVfs.create({
      dbName,
      debounceMs: 60_000,
    });
    createdVfs.push(first);
    expect((await first.writeFile("C:\\last.txt", "written")).ok).toBe(true);
    first.flushSync();
    expect(
      localStorage.getItem(`deskweb.vfs.pending.${dbName}`),
    ).not.toBeNull();

    // Simulate a new page before the debounced IndexedDB write ever fires.
    const second = await IndexedDbVfs.create({ dbName });
    createdVfs.push(second);
    expect(valueOf(await second.readFile("C:\\last.txt"))).toBe("written");
    expect(localStorage.getItem(`deskweb.vfs.pending.${dbName}`)).toBeNull();
  });

  it("reports persistence failures and rejects flush instead of hiding them", async () => {
    const dbName = nextDbName();
    const warnings: Array<{ kind: string; message: string }> = [];
    const vfs = await IndexedDbVfs.create({
      dbName,
      onWarning: (warning) => warnings.push(warning),
    });
    createdVfs.push(vfs);
    expect((await vfs.writeFile("C:\\quota.txt", "data")).ok).toBe(true);

    const put = vi
      .spyOn(IDBObjectStore.prototype, "put")
      .mockImplementation(() => {
        throw new DOMException("Storage quota exceeded", "QuotaExceededError");
      });
    try {
      await expect(vfs.flush()).rejects.toThrow(/quota/i);
    } finally {
      put.mockRestore();
    }
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: "persist-error" }),
      ]),
    );
  });

  it("reports corrupted data, starts with a fresh tree and heals the database", async () => {
    const dbName = nextDbName();
    const first = await IndexedDbVfs.create({ dbName });
    createdVfs.push(first);
    expect((await first.writeFile("C:\\before.txt", "old")).ok).toBe(true);
    await first.flush();
    await first.dispose();

    const db = await openDB(dbName, 3);
    await db.put("fs", { version: 99, root: {} }, "root");
    db.close();

    const warnings: Array<{ kind: string; message: string }> = [];
    const recovered = await IndexedDbVfs.create({
      dbName,
      onWarning: (warning) => warnings.push(warning),
    });
    createdVfs.push(recovered);
    expect(warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: "corrupted" })]),
    );
    expect((await recovered.stat("C:\\before.txt")).ok).toBe(false);
    expect((await recovered.stat("C:\\DESKWEB\\DOCS\\README.TXT")).ok).toBe(
      true,
    );

    const healed = await openDB(dbName, 3);
    try {
      const manifest: unknown = await healed.get("fs", "root");
      expect((manifest as { kind?: string } | undefined)?.kind).toBe(
        "deskweb.vfs.idb",
      );
    } finally {
      healed.close();
    }
  });
});
