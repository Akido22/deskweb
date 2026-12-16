import "fake-indexeddb/auto";
import { deleteDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerApps } from "../src/apps";
import { AppRegistryImpl } from "../src/kernel/apps";
import {
  disposePersistence,
  initPersistence,
} from "../src/persistence/desktop";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import {
  IndexedDbVfs,
  MemoryVfs,
  type Result,
} from "../src/vfs";
import {
  createWindowManager,
  type WindowManager,
} from "../src/wm/wm";

const DB_NAME = "deskweb-persistence-reload-test";

const dummyIO: TerminalIO = {
  write: () => undefined,
  writeLine: () => undefined,
  clear: () => undefined,
  onLine: () => undefined,
};

const managers: WindowManager[] = [];
const vfsInstances: Array<{ dispose?: () => Promise<void> }> = [];
const roots: HTMLElement[] = [];

class FlushableMemoryVfs extends MemoryVfs {
  flushCount = 0;

  async flush(): Promise<void> {
    this.flushCount += 1;
  }
}

function tick(ms = 0): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

afterEach(async () => {
  disposePersistence();
  for (const manager of managers.splice(0)) {
    manager.dispose();
  }
  for (const root of roots.splice(0)) {
    root.remove();
  }
  for (const vfs of vfsInstances.splice(0)) {
    await vfs.dispose?.();
  }
  document.body.replaceChildren();
  localStorage.clear();
  try {
    await deleteDB(DB_NAME);
  } catch {
    // Database may not exist; it is not a test failure.
  }
  vi.restoreAllMocks();
});

describe("persistence coordinator", () => {
  it("flushes VFS and WM layout on page lifecycle events", () => {
    const vfs = new FlushableMemoryVfs();
    const saveLayout = vi.fn(
      async (): Promise<Result<void>> => ({ ok: true, value: undefined }),
    );
    const manager: Pick<WindowManager, "saveLayout"> = { saveLayout };
    const cleanup = initPersistence({ vfs, wm: manager, window });

    window.dispatchEvent(new Event("pagehide"));
    expect(vfs.flushCount).toBe(1);
    expect(saveLayout).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event("beforeunload"));
    expect(vfs.flushCount).toBe(2);
    expect(saveLayout).toHaveBeenCalledTimes(2);

    cleanup();
    window.dispatchEvent(new Event("pagehide"));
    expect(vfs.flushCount).toBe(2);
    expect(saveLayout).toHaveBeenCalledTimes(2);
  });
});

describe("reload restoration", () => {
  it("restores VFS files, shell history and WM layout after a reload", async () => {
    const vfs1 = await IndexedDbVfs.create({ dbName: DB_NAME });
    vfsInstances.push(vfs1);
    const apps1 = new AppRegistryImpl();
    registerApps(apps1);
    const shell1 = new Shell({
      vfs: vfs1,
      io: dummyIO,
      apps: apps1,
      mode: "fullscreen",
    });
    await shell1.executeLine("echo reload > C:\\persisted.txt");
    const historyBefore = [...shell1.context.history.entries()];

    const root1 = document.createElement("div");
    document.body.append(root1);
    roots.push(root1);
    const wm1 = createWindowManager({
      vfs: vfs1,
      shell: shell1,
      apps: apps1,
    });
    managers.push(wm1);
    wm1.mount(root1);
    wm1.open("notepad");
    wm1.setMode("tiled");
    await wm1.saveLayout();
    await vfs1.flush();
    wm1.dispose();
    root1.remove();
    await vfs1.dispose();

    const vfs2 = await IndexedDbVfs.create({ dbName: DB_NAME });
    vfsInstances.push(vfs2);
    const apps2 = new AppRegistryImpl();
    registerApps(apps2);
    const shell2 = new Shell({
      vfs: vfs2,
      io: dummyIO,
      apps: apps2,
      mode: "fullscreen",
    });
    expect([...shell2.context.history.entries()]).toEqual(historyBefore);
    expect(await vfs2.readFile("C:\\persisted.txt")).toEqual({
      ok: true,
      value: "reload",
    });

    const root2 = document.createElement("div");
    document.body.append(root2);
    roots.push(root2);
    const wm2 = createWindowManager({
      vfs: vfs2,
      shell: shell2,
      apps: apps2,
    });
    managers.push(wm2);
    wm2.mount(root2);
    await tick();
    expect(wm2.getMode()).toBe("tiled");
    expect(wm2.list().map((info) => info.appId)).toEqual(["notepad"]);
  });
});
