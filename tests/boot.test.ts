import "fake-indexeddb/auto";
import { deleteDB, openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  runBoot,
  type BootContext,
  type BootError,
  type BootNotice,
} from "../src/boot/boot";
import { BIOS_LOGO } from "../src/boot/post";
import { IndexedDbVfs, MemoryVfs, type Vfs } from "../src/vfs";

type DisposableVfs = Vfs & { dispose?: () => Promise<void> };

const readyContexts: BootContext[] = [];

function createRoot(): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  return root;
}

function tick(ms = 0): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitFor(
  condition: () => boolean,
  timeoutMs = 1000,
): Promise<void> {
  const startedAt = Date.now();
  while (!condition()) {
    if (Date.now() - startedAt > timeoutMs) {
      throw new Error("Timed out waiting for boot condition");
    }
    await tick(5);
  }
}

function rememberContext(context: BootContext): void {
  readyContexts.push(context);
}

function bootWithAutoContinue(
  root: HTMLElement,
  autoContinueMs = 10,
): Promise<BootContext> {
  return new Promise<BootContext>((resolve, reject) => {
    void runBoot({
      root,
      skipDelayMs: 0,
      autoContinueMs,
      onReady: (context) => {
        rememberContext(context);
        resolve(context);
      },
      onError: (error) => {
        reject(new Error(`${error.code}: ${error.message}`));
      },
    }).catch((error: unknown) => {
      reject(error);
    });
  });
}

/** Capture the boot screen once `ready` is reached, then press Enter. */
async function screenAtReady(root: HTMLElement): Promise<string> {
  const bootPromise = runBoot({
    root,
    skipDelayMs: 0,
    autoContinueMs: 1000,
    onReady: (context) => {
      rememberContext(context);
    },
    onError: (error) => {
      throw new Error(`${error.code}: ${error.message}`);
    },
  });
  await waitFor(() =>
    (root.querySelector("#boot-screen")?.textContent ?? "").includes(
      "Press ENTER to continue...",
    ),
  );
  const text = root.querySelector("#boot-screen")?.textContent ?? "";
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  await bootPromise;
  return text;
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(async () => {
  for (const context of readyContexts) {
    const vfs = context.vfs as DisposableVfs;
    if (vfs.dispose) {
      await vfs.dispose();
    }
  }
  readyContexts.length = 0;
  document.body.replaceChildren();
  localStorage.clear();
  vi.unstubAllGlobals();
  try {
    await deleteDB("deskweb");
  } catch {
    // The database may not exist or may still be closing; not a test failure.
  }
});

describe("runBoot", () => {
  it("uses the three-line ULS logo within 50 columns", () => {
    expect(BIOS_LOGO).toEqual([
      "░█░█░█░░░█▀▀░░░▄▀▄░░░░█▀▀░░░░▀▀█",
      "░█░█░█░░░█░░░░░█/█░░░░▀▀▄░░░░░▀▄",
      "░▀▀▀░▀▀▀░▀▀▀░░░░▀░░▀░░▀▀░░▀░░▀▀░",
    ]);
    expect(
      BIOS_LOGO.every((line) => line.length <= 50 && line.trim().length > 0),
    ).toBe(true);
  });

  it("calls onReady exactly once", async () => {
    const root = createRoot();
    let calls = 0;
    await new Promise<void>((resolve) => {
      void runBoot({
        root,
        skipDelayMs: 0,
        autoContinueMs: 20,
        onReady: (context) => {
          calls += 1;
          rememberContext(context);
          resolve();
        },
        onError: (error) => {
          throw new Error(`${error.code}: ${error.message}`);
        },
      });
    });
    await tick(30);
    expect(calls).toBe(1);
  });

  it("uses IndexedDbVfs when IndexedDB is available", async () => {
    const root = createRoot();
    const context = await bootWithAutoContinue(root);
    expect(context.vfs).toBeInstanceOf(IndexedDbVfs);
    expect(context.vfsBackend).toBe("idb");
  });

  it("falls back to MemoryVfs when IndexedDB is unavailable", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const root = createRoot();
    const context = await bootWithAutoContinue(root);
    expect(context.vfs).toBeInstanceOf(MemoryVfs);
    expect(context.vfsBackend).toBe("memory");
  });

  it("notifies the host when it falls back to an in-memory filesystem", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const root = createRoot();
    const notices: BootNotice[] = [];
    await new Promise<void>((resolve, reject) => {
      void runBoot({
        root,
        skipDelayMs: 0,
        autoContinueMs: 10,
        onNotice: (notice) => notices.push(notice),
        onReady: (context) => {
          rememberContext(context);
          resolve();
        },
        onError: (error) =>
          reject(new Error(`${error.code}: ${error.message}`)),
      });
    });
    expect(notices).toContain("vfs-memory");
  });

  it("reports corrupted saved filesystem data but still starts", async () => {
    const db = await openDB("deskweb", 2, {
      upgrade(database) {
        database.createObjectStore("fs");
        database.createObjectStore("blobs");
      },
    });
    await db.put("fs", { version: 99, root: {} }, "root");
    db.close();

    const root = createRoot();
    const notices: BootNotice[] = [];
    const context = await new Promise<BootContext>((resolve, reject) => {
      void runBoot({
        root,
        skipDelayMs: 0,
        autoContinueMs: 10,
        onNotice: (notice) => notices.push(notice),
        onReady: (ready) => {
          rememberContext(ready);
          resolve(ready);
        },
        onError: (error) =>
          reject(new Error(`${error.code}: ${error.message}`)),
      });
    });
    expect(notices).toContain("vfs-corrupted");
    expect(context.vfsBackend).toBe("idb");
    expect((await context.vfs.stat("C:\\DESKWEB\\DOCS\\README.TXT")).ok).toBe(
      true,
    );
  });

  it("removes the boot element before calling onReady", async () => {
    const root = createRoot();
    let bootPresentInCallback: boolean | null = null;
    await new Promise<void>((resolve) => {
      void runBoot({
        root,
        skipDelayMs: 0,
        autoContinueMs: 10,
        onReady: (context) => {
          rememberContext(context);
          bootPresentInCallback = root.querySelector("#boot") !== null;
          resolve();
        },
        onError: (error) => {
          throw new Error(`${error.code}: ${error.message}`);
        },
      });
    });
    expect(bootPresentInCallback).toBe(false);
    expect(document.querySelector("#boot")).toBeNull();
  });

  it("keeps sequence alive when a key skips stages before ready", async () => {
    const root = createRoot();
    const ready = new Promise<BootContext>((resolve) => {
      void runBoot({
        root,
        skipDelayMs: 0,
        autoContinueMs: 30,
        onReady: (context) => {
          rememberContext(context);
          resolve(context);
        },
        onError: (error) => {
          throw new Error(`${error.code}: ${error.message}`);
        },
      });
    });
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" }));
    const context = await ready;
    expect(context.vfsBackend).toBe("idb");
    expect(document.querySelector("#boot")).toBeNull();
  });

  it("auto-continues after autoContinueMs without input", async () => {
    const root = createRoot();
    const startedAt = Date.now();
    const context = await bootWithAutoContinue(root, 50);
    const elapsed = Date.now() - startedAt;
    expect(context.shell).toBeDefined();
    expect(elapsed).toBeGreaterThanOrEqual(40);
  });

  it("prints the BIOS POST title and hands off on Enter", async () => {
    const root = createRoot();
    let resolveReady: (context: BootContext) => void = () => undefined;
    let rejectReady: (reason?: unknown) => void = () => undefined;
    const ready = new Promise<BootContext>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    const bootPromise = runBoot({
      root,
      skipDelayMs: 0,
      autoContinueMs: 1000,
      onReady: (context) => {
        rememberContext(context);
        resolveReady(context);
      },
      onError: (error) => {
        rejectReady(new Error(`${error.code}: ${error.message}`));
      },
    });

    await waitFor(() =>
      (root.querySelector("#boot-screen")?.textContent ?? "").includes(
        "Press ENTER to continue...",
      ),
    );
    const screen = root.querySelector("#boot-screen");
    expect(screen?.textContent ?? "").toContain("ULS 0.5.3");
    expect(screen?.textContent ?? "").toContain("BIOS Version : 0.5.3");
    expect(screen?.textContent ?? "").toContain("Press ENTER to continue...");

    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const context = await ready;
    await bootPromise;
    expect(context.vfsBackend).toBe("idb");
    expect(document.querySelector("#boot")).toBeNull();
  });

  it("shows navigator CPU and memory hints in the POST lines", async () => {
    vi.stubGlobal("navigator", {
      hardwareConcurrency: 8,
      deviceMemory: 8,
    });
    const root = createRoot();
    const text = await screenAtReady(root);

    expect(text).toContain("ULS 0.5.3");
    expect(text).toContain("BIOS Version : 0.5.3");
    expect(text).toContain(
      "Main Processor : Web CPU @ 60 Hz (logical cores: 8)",
    );
    expect(text).toContain("Memory Test : 640K OK (system RAM: 8 GB approx.)");
  });

  it("falls back to unavailable when navigator hardware hints are missing", async () => {
    vi.stubGlobal("navigator", {});
    const root = createRoot();
    const text = await screenAtReady(root);

    expect(text).toContain(
      "Main Processor : Web CPU @ 60 Hz (logical cores: unavailable)",
    );
    expect(text).toContain("Memory Test : 640K OK (system RAM: unavailable)");
  });

  it("treats invalid navigator hardware hints as unavailable", async () => {
    vi.stubGlobal("navigator", {
      hardwareConcurrency: 0,
      deviceMemory: Number.NaN,
    });
    const root = createRoot();
    const text = await screenAtReady(root);

    expect(text).toContain("(logical cores: unavailable)");
    expect(text).toContain("(system RAM: unavailable)");
  });

  it("reports E_VFS_INIT and does not call onReady when both backends fail", async () => {
    vi.resetModules();
    vi.doMock("../src/vfs", async (importOriginal) => {
      const actual = await importOriginal<typeof import("../src/vfs")>();
      class FailingIndexedDbVfs {
        static async create(): Promise<never> {
          throw new Error("IndexedDB failed");
        }
      }
      class FailingMemoryVfs {
        constructor() {
          throw new Error("Memory VFS failed");
        }
      }
      return {
        ...actual,
        IndexedDbVfs:
          FailingIndexedDbVfs as unknown as typeof actual.IndexedDbVfs,
        MemoryVfs: FailingMemoryVfs as unknown as typeof actual.MemoryVfs,
      };
    });

    try {
      const { runBoot: failingBoot } = await import("../src/boot/boot");
      const root = createRoot();
      let onReadyCalled = false;
      let onError: BootError | undefined;
      const errors: string[] = [];
      const errorSpy = vi
        .spyOn(console, "error")
        .mockImplementation((...args: unknown[]) => {
          errors.push(args.map(String).join(" "));
        });
      const warnSpy = vi
        .spyOn(console, "warn")
        .mockImplementation(() => undefined);

      await failingBoot({
        root,
        skipDelayMs: 0,
        autoContinueMs: 10,
        onReady: () => {
          onReadyCalled = true;
        },
        onError: (error) => {
          onError = error;
        },
      });

      expect(onReadyCalled).toBe(false);
      expect(onError?.code).toBe("E_VFS_INIT");
      expect(root.querySelector("#boot")).not.toBeNull();
      expect(root.textContent).toContain("Boot halted.");
      expect(root.textContent).toContain("Reason: E_VFS_INIT");
      expect(root.textContent).toContain("Press F5 to retry.");
      expect(errors.length).toBeGreaterThan(0);
      errorSpy.mockRestore();
      warnSpy.mockRestore();
    } finally {
      vi.doUnmock("../src/vfs");
      vi.resetModules();
    }
  });
});
