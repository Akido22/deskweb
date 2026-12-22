import "fake-indexeddb/auto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  IndexedDbVfs,
  MAX_FILE_BYTES,
  MemoryVfs,
  VFS_SNAPSHOT_VERSION,
  VfsOperationError,
  deserializeVfs,
  migrateVfsSnapshot,
  normalizePath,
  registerVfsMigration,
  type Result,
  type Vfs,
  type VfsError,
} from "../src/vfs";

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
      "Welcome to DeskWeb 0.10.0 «Beige»",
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

  it("uses snapshot version 1, rejects unknown versions and runs migrations", async () => {
    const vfs = await create();
    expect((await vfs.writeFile("C:\\a.txt", "hello")).ok).toBe(true);
    const snapshot = JSON.parse(valueOf(await vfs.exportJson())) as Record<
      string,
      unknown
    >;
    expect(snapshot["version"]).toBe(VFS_SNAPSHOT_VERSION);
    expect(deserializeVfs(snapshot).ok).toBe(true);
    expect(deserializeVfs({ ...snapshot, version: 0 }).ok).toBe(false);
    expect(deserializeVfs({ ...snapshot, version: 99 }).ok).toBe(false);

    const unregister = registerVfsMigration(1, (value) => ({
      ...value,
      version: 2,
    }));
    try {
      const migrated = migrateVfsSnapshot(snapshot, 2);
      expect(migrated.ok).toBe(true);
      if (migrated.ok) {
        expect(migrated.value["version"]).toBe(2);
      }
    } finally {
      unregister();
    }
    expect(migrateVfsSnapshot(snapshot, 2).ok).toBe(false);
  });

  it("uses UTF-8 byte lengths for file sizes", async () => {
    const vfs = await create();
    const content = "«Beige»";
    expect((await vfs.writeFile("C:\\beige.txt", content)).ok).toBe(true);
    expect(valueOf(await vfs.stat("C:\\beige.txt")).size).toBe(
      new TextEncoder().encode(content).length,
    );
  });

  it("rejects files larger than 1 MiB", async () => {
    const vfs = await create();
    expect(
      errorOf(
        await vfs.writeFile("C:\\big.txt", "x".repeat(MAX_FILE_BYTES + 1)),
      ).code,
    ).toBe("E_IO");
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
});
