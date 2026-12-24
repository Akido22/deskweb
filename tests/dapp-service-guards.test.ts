import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DAPP_PERMISSIONS,
  DappPermissionError,
  DappPermissionManager,
  DappRegistry,
  guardDappServices,
  type DappHostServices,
  type DappManifest,
  type DappPackage,
  type DappPermission,
} from "../src/dapps";
import type { AppDialogs } from "../src/kernel/services";
import { MemoryVfs } from "../src/vfs";

const encoder = new TextEncoder();
let dbSequence = 0;
let registries: DappRegistry[] = [];
let managers: DappPermissionManager[] = [];
let createdDbs = new Set<string>();

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-dapp-guards-test-${dbSequence}`;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function makePackage(permissions: DappPermission[]): DappPackage {
  const manifest: DappManifest = {
    id: "notes-plus",
    version: "1.0.0",
    icon: "📝",
    permissions: [...permissions],
    entry: "app/index.html",
  };
  return {
    format: "json",
    manifest,
    files: new Map([["app/index.html", encoder.encode("<p>App</p>")]]),
  };
}

function syncPermissionCode(run: () => unknown): string | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof DappPermissionError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

interface Fixture {
  manager: DappPermissionManager;
  registry: DappRegistry;
  id: string;
  host: DappHostServices;
  vfs: MemoryVfs;
  services: ReturnType<typeof guardDappServices>;
  mocks: {
    confirm: ReturnType<typeof vi.fn>;
    alert: ReturnType<typeof vi.fn>;
    prompt: ReturnType<typeof vi.fn>;
    openFile: ReturnType<typeof vi.fn>;
    saveFile: ReturnType<typeof vi.fn>;
    clipboardRead: ReturnType<typeof vi.fn>;
    clipboardWrite: ReturnType<typeof vi.fn>;
    notify: ReturnType<typeof vi.fn>;
    fetch: ReturnType<typeof vi.fn>;
  };
}

async function setup(
  permissions: DappPermission[] = [...DAPP_PERMISSIONS],
): Promise<Fixture> {
  const dbName = nextDbName();
  createdDbs.add(dbName);
  const registry = await DappRegistry.create({ dbName });
  registries.push(registry);
  const id = "notes-plus";
  await registry.install(makePackage(permissions));
  const manager = await DappPermissionManager.create(registry);
  managers.push(manager);

  const vfs = new MemoryVfs();
  const confirm = vi.fn(async () => true);
  const alert = vi.fn(async () => undefined);
  const prompt = vi.fn(async () => "answer");
  const openFile = vi.fn(async () => "c:\\picked.txt");
  const saveFile = vi.fn(async () => "c:\\saved.txt");
  const dialogs: AppDialogs = {
    confirm,
    alert,
    prompt,
    openFile,
    saveFile,
  };
  const clipboardRead = vi.fn(async () => "clipboard text");
  const clipboardWrite = vi.fn(async () => undefined);
  const notify = vi.fn();
  const fetch = vi.fn(async () => ({ ok: true }) as Response);
  const host: DappHostServices = {
    vfs,
    storage: registry.storage(id),
    dialogs,
    clipboard: { readText: clipboardRead, writeText: clipboardWrite },
    notifications: { show: notify },
    network: { fetch },
  };
  return {
    manager,
    registry,
    id,
    host,
    vfs,
    services: guardDappServices(manager, id, host),
    mocks: {
      confirm,
      alert,
      prompt,
      openFile,
      saveFile,
      clipboardRead,
      clipboardWrite,
      notify,
      fetch,
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  registries = [];
  managers = [];
  createdDbs = new Set<string>();
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const manager of managers) {
    manager.dispose();
  }
  for (const registry of registries) {
    registry.dispose();
  }
  for (const dbName of createdDbs) {
    await deleteDatabase(dbName);
  }
  localStorage.clear();
});

describe("guarded .dapp host services", () => {
  it("denies every guarded call before any grant and leaves host services untouched", async () => {
    const fixture = await setup();
    const { services, vfs, mocks } = fixture;
    const spies = {
      readFile: vi.spyOn(vfs, "readFile"),
      readBinary: vi.spyOn(vfs, "readBinary"),
      readBlob: vi.spyOn(vfs, "readBlob"),
      exists: vi.spyOn(vfs, "exists"),
      stat: vi.spyOn(vfs, "stat"),
      ls: vi.spyOn(vfs, "ls"),
      writeFile: vi.spyOn(vfs, "writeFile"),
      writeBinary: vi.spyOn(vfs, "writeBinary"),
      mkdir: vi.spyOn(vfs, "mkdir"),
      rm: vi.spyOn(vfs, "rm"),
      copy: vi.spyOn(vfs, "copy"),
      move: vi.spyOn(vfs, "move"),
      exportJson: vi.spyOn(vfs, "exportJson"),
      importJson: vi.spyOn(vfs, "importJson"),
      clear: vi.spyOn(vfs, "clear"),
    };
    const denied = (permission: DappPermission) => ({
      name: "DappPermissionError",
      code: "permission-denied",
      permission,
    });

    const vfsCalls: Array<[string, () => Promise<unknown>, DappPermission]> = [
      ["readFile", () => services.vfs.readFile("c:\\a.txt"), "vfs.read"],
      ["readBinary", () => services.vfs.readBinary("c:\\a.txt"), "vfs.read"],
      ["readBlob", () => services.vfs.readBlob("c:\\a.txt"), "vfs.read"],
      ["exists", () => services.vfs.exists("c:\\a.txt"), "vfs.read"],
      ["stat", () => services.vfs.stat("c:\\a.txt"), "vfs.read"],
      ["ls", () => services.vfs.ls("c:\\"), "vfs.read"],
      [
        "writeFile",
        () => services.vfs.writeFile("c:\\a.txt", "x"),
        "vfs.write",
      ],
      [
        "writeBinary",
        () => services.vfs.writeBinary("c:\\a.bin", new Uint8Array([1])),
        "vfs.write",
      ],
      ["mkdir", () => services.vfs.mkdir("c:\\new"), "vfs.write"],
      ["rm", () => services.vfs.rm("c:\\a.txt"), "vfs.write"],
      ["copy", () => services.vfs.copy("c:\\a.txt", "c:\\b.txt"), "vfs.read"],
      ["move", () => services.vfs.move("c:\\a.txt", "c:\\b.txt"), "vfs.read"],
      ["exportJson", () => services.vfs.exportJson(), "vfs.read"],
      ["importJson", () => services.vfs.importJson("{}"), "vfs.write"],
      ["clear", () => services.vfs.clear(), "vfs.write"],
    ];
    for (const [, call, permission] of vfsCalls) {
      await expect(call()).rejects.toMatchObject(denied(permission));
    }
    for (const spy of Object.values(spies)) {
      expect(spy).not.toHaveBeenCalled();
    }
    // normalize() is pure path parsing and does not touch filesystem data.
    expect(services.vfs.normalize("a.txt", "c:\\").ok).toBe(true);

    await expect(
      services.dialogs.confirm({ message: "Continue?" }),
    ).rejects.toMatchObject(denied("dialogs"));
    await expect(
      services.dialogs.alert({ message: "Hello" }),
    ).rejects.toMatchObject(denied("dialogs"));
    await expect(
      services.dialogs.prompt({ message: "Name" }),
    ).rejects.toMatchObject(denied("dialogs"));
    await expect(services.dialogs.openFile()).rejects.toMatchObject(
      denied("dialogs"),
    );
    await expect(services.dialogs.saveFile()).rejects.toMatchObject(
      denied("dialogs"),
    );
    for (const mock of [
      mocks.confirm,
      mocks.alert,
      mocks.prompt,
      mocks.openFile,
      mocks.saveFile,
    ]) {
      expect(mock).not.toHaveBeenCalled();
    }

    await expect(
      services.storage.get("draft", "fallback"),
    ).rejects.toMatchObject(denied("storage"));
    await expect(
      services.storage.set("draft", { text: "x" }),
    ).rejects.toMatchObject(denied("storage"));
    await expect(services.storage.remove("draft")).rejects.toMatchObject(
      denied("storage"),
    );
    await expect(services.storage.clear()).rejects.toMatchObject(
      denied("storage"),
    );
    await expect(services.storage.getVersion()).rejects.toMatchObject(
      denied("storage"),
    );
    await expect(services.storage.migrateTo(2, [])).rejects.toMatchObject(
      denied("storage"),
    );
    expect(await fixture.host.storage.get("draft", "fallback")).toBe(
      "fallback",
    );

    await expect(services.clipboard.readText()).rejects.toMatchObject(
      denied("clipboard"),
    );
    await expect(services.clipboard.writeText("text")).rejects.toMatchObject(
      denied("clipboard"),
    );
    expect(mocks.clipboardRead).not.toHaveBeenCalled();
    expect(mocks.clipboardWrite).not.toHaveBeenCalled();

    expect(syncPermissionCode(() => services.notifications.show("Hi"))).toBe(
      "permission-denied",
    );
    expect(mocks.notify).not.toHaveBeenCalled();

    await expect(
      services.network.fetch("https://example.test/"),
    ).rejects.toMatchObject(denied("network"));
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("enforces the VFS read/write permission matrix on every call", async () => {
    const fixture = await setup();
    const { manager, id, services, vfs } = fixture;
    await vfs.writeFile("c:\\notes.txt", "hello");
    await manager.grant(id, ["vfs.read"]);
    const writeSpy = vi.spyOn(vfs, "writeFile");
    const copySpy = vi.spyOn(vfs, "copy");
    const clearSpy = vi.spyOn(vfs, "clear");

    expect((await services.vfs.readFile("c:\\notes.txt")).ok).toBe(true);
    expect((await services.vfs.exists("c:\\notes.txt")).ok).toBe(true);
    expect((await services.vfs.ls("c:\\")).ok).toBe(true);
    expect((await services.vfs.exportJson()).ok).toBe(true);

    for (const call of [
      () => services.vfs.writeFile("c:\\notes.txt", "changed"),
      () => services.vfs.mkdir("c:\\new"),
      () => services.vfs.rm("c:\\notes.txt"),
      () => services.vfs.copy("c:\\notes.txt", "c:\\copy.txt"),
      () => services.vfs.move("c:\\notes.txt", "c:\\moved.txt"),
      () => services.vfs.importJson("{}"),
      () => services.vfs.clear(),
    ]) {
      await expect(call()).rejects.toMatchObject({
        name: "DappPermissionError",
        code: "permission-denied",
        permission: "vfs.write",
      });
    }
    expect(writeSpy).not.toHaveBeenCalled();
    expect(copySpy).not.toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();
    expect((await vfs.readFile("c:\\notes.txt")).ok).toBe(true);

    await manager.grant(id, ["vfs.write"]);
    expect((await services.vfs.writeFile("c:\\notes.txt", "changed")).ok).toBe(
      true,
    );
    expect((await services.vfs.copy("c:\\notes.txt", "c:\\copy.txt")).ok).toBe(
      true,
    );
    expect((await services.vfs.move("c:\\copy.txt", "c:\\moved.txt")).ok).toBe(
      true,
    );
    expect((await services.vfs.rm("c:\\moved.txt")).ok).toBe(true);
    expect((await services.vfs.mkdir("c:\\new")).ok).toBe(true);
    const snapshot = await services.vfs.exportJson();
    if (!snapshot.ok) {
      throw new Error(snapshot.error.message);
    }
    expect((await services.vfs.importJson(snapshot.value)).ok).toBe(true);
    expect((await services.vfs.clear()).ok).toBe(true);

    await manager.revoke(id, "vfs.read");
    await expect(services.vfs.readFile("c:\\notes.txt")).rejects.toMatchObject({
      code: "permission-denied",
      permission: "vfs.read",
    });
    // exportJson is a read and must stop working even though vfs.write remains.
    await expect(services.vfs.exportJson()).rejects.toMatchObject({
      code: "permission-denied",
      permission: "vfs.read",
    });
  });

  it("checks dialogs, storage, clipboard and notifications on every call, including after revocation", async () => {
    const fixture = await setup();
    const { manager, id, services, host, mocks } = fixture;
    await manager.grant(id, [
      "dialogs",
      "storage",
      "clipboard",
      "notifications",
    ]);

    expect(services.vfs.normalize("a", "c:\\").ok).toBe(true);
    expect(await services.dialogs.confirm({ message: "?" })).toBe(true);
    expect(await services.dialogs.alert({ message: "!" })).toBeUndefined();
    expect(await services.dialogs.prompt({ message: "Name" })).toBe("answer");
    expect(await services.dialogs.openFile()).toBe("c:\\picked.txt");
    expect(await services.dialogs.saveFile()).toBe("c:\\saved.txt");

    await services.storage.set("draft", { text: "kept" });
    expect(await services.storage.get("draft", null)).toEqual({ text: "kept" });
    expect(await services.storage.getVersion()).toBe(1);
    expect(
      await services.storage.migrateTo(2, [
        { from: 1, to: 2, migrate: (values) => ({ ...values, v: 2 }) },
      ]),
    ).toBe(2);
    expect(await services.storage.get("v", 0)).toBe(2);
    await services.storage.remove("v");
    expect(await services.storage.get("v", 0)).toBe(0);
    await services.storage.clear();
    expect(await services.storage.get("draft", "missing")).toBe("missing");

    await services.clipboard.writeText("hello");
    expect(await services.clipboard.readText()).toBe("clipboard text");
    expect(mocks.clipboardWrite).toHaveBeenCalledWith("hello");
    expect(mocks.clipboardRead).toHaveBeenCalledTimes(1);
    services.notifications.show("toast");
    expect(mocks.notify).toHaveBeenCalledWith("toast");

    await manager.revoke(id, "clipboard");
    await expect(services.clipboard.readText()).rejects.toMatchObject({
      code: "permission-denied",
      permission: "clipboard",
    });
    expect(mocks.clipboardRead).toHaveBeenCalledTimes(1);

    await services.storage.set("kept-by-host", true);
    await manager.revoke(id, "storage");
    await expect(
      services.storage.get("kept-by-host", false),
    ).rejects.toMatchObject({
      code: "permission-denied",
      permission: "storage",
    });
    expect(await host.storage.get("kept-by-host", false)).toBe(true);

    await manager.revoke(id, "notifications");
    expect(
      syncPermissionCode(() => services.notifications.show("blocked")),
    ).toBe("permission-denied");
    expect(mocks.notify).toHaveBeenCalledTimes(1);

    await manager.revoke(id, "dialogs");
    await expect(
      services.dialogs.alert({ message: "blocked" }),
    ).rejects.toMatchObject({
      code: "permission-denied",
      permission: "dialogs",
    });
    expect(mocks.alert).toHaveBeenCalledTimes(1);
  });

  it("allows network only after its own explicit grant, even when every other permission is granted", async () => {
    const nonNetwork = DAPP_PERMISSIONS.filter(
      (permission) => permission !== "network",
    );
    const fixture = await setup(nonNetwork);
    const { manager, id, services, mocks } = fixture;
    await manager.grant(id, nonNetwork);

    await expect(
      services.network.fetch("https://example.test/"),
    ).rejects.toMatchObject({
      name: "DappPermissionError",
      code: "permission-denied",
      permission: "network",
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(syncPermissionCode(() => manager.assert(id, "network"))).toBe(
      "permission-denied",
    );

    await expect(manager.grant(id, ["network"])).rejects.toMatchObject({
      code: "not-requested",
      permission: "network",
    });
    expect(mocks.fetch).not.toHaveBeenCalled();
  });

  it("allows an explicitly requested network permission after a separate approval and rechecks revoke", async () => {
    const fixture = await setup();
    const { manager, id, services, mocks } = fixture;
    await manager.grant(id, [...DAPP_PERMISSIONS]);
    await expect(
      services.network.fetch("https://example.test/", { method: "GET" }),
    ).resolves.toMatchObject({ ok: true });
    expect(mocks.fetch).toHaveBeenCalledWith("https://example.test/", {
      method: "GET",
    });

    await manager.revoke(id, "network");
    await expect(
      services.network.fetch("https://example.test/"),
    ).rejects.toMatchObject({
      code: "permission-denied",
      permission: "network",
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });
});
