import "fake-indexeddb/auto";
import { describe, expect, it, vi } from "vitest";
import {
  IndexedDbVfs,
  MemoryVfs,
  type Result,
  type VfsPersistenceWarning,
  type VfsTransferProgress,
} from "../src/vfs";

function valueOf<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new Error(`${result.error.code}: ${result.error.message}`);
  }
  return result.value;
}

describe("recursive directory transfer", () => {
  it("copies and moves a tree with progress, and aborts without a partial target", async () => {
    const vfs = new MemoryVfs();
    expect((await vfs.mkdir("C:\\SRC")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\SRC\\SUB")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\DEST")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\SRC\\A.TXT", "a")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\SRC\\SUB\\B.TXT", "b")).ok).toBe(true);
    const bytes = new Uint8Array([0, 1, 250, 255]);
    expect((await vfs.writeBinary("C:\\SRC\\SUB\\C.BIN", bytes)).ok).toBe(true);

    const controller = new AbortController();
    const seen: number[] = [];
    const aborted = await vfs.copy("C:\\SRC", "C:\\DEST", {
      signal: controller.signal,
      onProgress: (progress) => {
        seen.push(progress.completed);
        if (progress.completed === 2) {
          controller.abort();
        }
      },
    });
    expect(aborted).toMatchObject({
      ok: false,
      error: { code: "E_ABORTED" },
    });
    expect(seen).toEqual([0, 1, 2]);
    expect((await vfs.stat("C:\\DEST\\SRC")).ok).toBe(false);
    expect((await vfs.stat("C:\\SRC\\A.TXT")).ok).toBe(true);

    const progress: VfsTransferProgress[] = [];
    const copied = await vfs.copy("C:\\SRC", "C:\\DEST", {
      signal: new AbortController().signal,
      onProgress: (update) => progress.push(update),
    });
    expect(copied.ok).toBe(true);
    expect(progress.at(-1)).toMatchObject({ completed: 3, total: 3 });
    expect(await vfs.readFile("C:\\DEST\\SRC\\A.TXT")).toMatchObject({
      ok: true,
      value: "a",
    });
    expect(
      Array.from(
        new Uint8Array(
          valueOf(await vfs.readBinary("C:\\DEST\\SRC\\SUB\\C.BIN")),
        ),
      ),
    ).toEqual(Array.from(bytes));

    const moved = await vfs.move("C:\\DEST\\SRC", "C:\\MOVED", {
      onProgress: () => undefined,
    });
    expect(moved.ok).toBe(true);
    expect((await vfs.stat("C:\\DEST\\SRC")).ok).toBe(false);
    expect(await vfs.readFile("C:\\MOVED\\A.TXT")).toMatchObject({
      ok: true,
      value: "a",
    });
    expect(
      Array.from(
        new Uint8Array(valueOf(await vfs.readBinary("C:\\MOVED\\SUB\\C.BIN"))),
      ),
    ).toEqual(Array.from(bytes));
  });

  it("rolls back a directory copy and returns E_QUOTA when persistence fails", async () => {
    const dbName = `deskweb-transfer-test-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const warnings: VfsPersistenceWarning[] = [];
    const vfs = await IndexedDbVfs.create({
      dbName,
      onWarning: (warning) => warnings.push(warning),
    });
    try {
      expect((await vfs.mkdir("C:\\SRC")).ok).toBe(true);
      expect((await vfs.mkdir("C:\\SRC\\SUB")).ok).toBe(true);
      expect((await vfs.mkdir("C:\\DEST")).ok).toBe(true);
      expect((await vfs.writeFile("C:\\SRC\\A.TXT", "a")).ok).toBe(true);
      const bytes = new Uint8Array([4, 5, 6]);
      expect((await vfs.writeBinary("C:\\SRC\\SUB\\DATA.BIN", bytes)).ok).toBe(
        true,
      );
      await vfs.flush();

      const put = vi
        .spyOn(IDBObjectStore.prototype, "put")
        .mockImplementationOnce(() => {
          throw new DOMException(
            "Storage quota exceeded",
            "QuotaExceededError",
          );
        });
      let copied: Result<void>;
      try {
        copied = await vfs.copy("C:\\SRC", "C:\\DEST");
      } finally {
        put.mockRestore();
      }
      expect(copied).toMatchObject({
        ok: false,
        error: { code: "E_QUOTA" },
      });
      expect((await vfs.stat("C:\\DEST\\SRC")).ok).toBe(false);
      expect(await vfs.readFile("C:\\SRC\\A.TXT")).toMatchObject({
        ok: true,
        value: "a",
      });
      expect(
        Array.from(
          new Uint8Array(
            valueOf(await vfs.readBinary("C:\\SRC\\SUB\\DATA.BIN")),
          ),
        ),
      ).toEqual(Array.from(bytes));
      expect(warnings.some((warning) => warning.kind === "persist-error")).toBe(
        true,
      );
    } finally {
      await vfs.dispose();
    }
  });
});
