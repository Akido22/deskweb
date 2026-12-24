import "fake-indexeddb/auto";
import { openDB } from "idb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DAPP_DB_VERSION,
  DappRegistry,
  DappRegistryError,
  compareDappVersions,
  type DappManifest,
  type DappPackage,
  type DappRegistryErrorCode,
  type DappRegistryOptions,
  type InstalledDapp,
} from "../src/dapps";
import {
  DEFAULT_PROFILE_ID,
  createProfile,
  deleteProfile,
  profileDappDbName,
  setActiveProfileId,
} from "../src/profiles/store";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
let dbSequence = 0;
let opened: DappRegistry[] = [];
let createdDbs = new Set<string>();

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-dapps-test-${dbSequence}`;
}

function watchDb(name: string): string {
  createdDbs.add(name);
  return name;
}

async function createRegistry(
  options: DappRegistryOptions = {},
): Promise<DappRegistry> {
  const dbName = watchDb(
    options.dbName ??
      (options.profileId === undefined
        ? nextDbName()
        : profileDappDbName(options.profileId)),
  );
  const registry = await DappRegistry.create({ ...options, dbName });
  opened.push(registry);
  return registry;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function errorCode(error: unknown): DappRegistryErrorCode | undefined {
  return error instanceof DappRegistryError ? error.code : undefined;
}

async function rejectionCode(
  promise: Promise<unknown>,
): Promise<DappRegistryErrorCode | undefined> {
  try {
    await promise;
  } catch (error) {
    return errorCode(error);
  }
  return undefined;
}

function makePackage(
  id = "notes-plus",
  version = "1.0.0",
  overrides: Partial<DappManifest> = {},
  contents: Record<string, string | Uint8Array> = {
    "app/index.html": "<!doctype html><title>Notes</title>",
  },
): DappPackage {
  const manifest: DappManifest = {
    id,
    version,
    icon: "📝",
    permissions: ["storage"],
    entry: "app/index.html",
    title: "Notes Plus",
    ...overrides,
  };
  const files = new Map<string, Uint8Array>();
  for (const [path, content] of Object.entries(contents)) {
    files.set(
      path,
      typeof content === "string" ? encoder.encode(content) : content.slice(),
    );
  }
  return { format: "zip", manifest, files };
}

beforeEach(() => {
  localStorage.clear();
  opened = [];
  createdDbs = new Set<string>();
});

afterEach(async () => {
  vi.restoreAllMocks();
  for (const registry of opened) {
    registry.dispose();
  }
  for (const name of createdDbs) {
    await deleteDatabase(name);
  }
  localStorage.clear();
});

describe("SemVer ordering for updates", () => {
  it.each([
    ["1.0.0", "1.0.0", 0],
    ["1.0.0", "1.0.1", -1],
    ["2.0.0", "10.0.0", -1],
    ["1.0.0", "1.0.0-rc.1", 1],
    ["1.0.0-alpha", "1.0.0-alpha.1", -1],
    ["1.0.0-alpha.1", "1.0.0-alpha.beta", -1],
    ["1.0.0-beta.2", "1.0.0-beta.11", -1],
    ["1.0.0-rc.1", "1.0.0", -1],
    ["1.0.0+build.1", "1.0.0+build.2", 0],
  ])("orders %s and %s as %i", (left, right, expected) => {
    expect(compareDappVersions(left, right)).toBe(expected);
  });

  it("rejects invalid versions instead of guessing", () => {
    expect(() => compareDappVersions("v1.0.0", "1.0.0")).toThrow(
      /invalid versions/,
    );
    expect(() => compareDappVersions("1.0", "1.0.0")).toThrow(
      /invalid versions/,
    );
  });
});

describe("DappRegistry lifecycle", () => {
  it("installs a package, exposes metadata and payload, and notifies subscribers", async () => {
    const registry = await createRegistry({ now: () => 1000 });
    const seen: Array<readonly InstalledDapp[]> = [];
    const unsubscribe = registry.subscribe((apps) => seen.push(apps));
    const pkg = makePackage();

    expect(registry.list()).toEqual([]);
    const installed = await registry.install(pkg);
    expect(installed).toEqual({
      id: "notes-plus",
      manifest: pkg.manifest,
      format: "zip",
      enabled: true,
      installedAt: 1000,
      updatedAt: 1000,
    });
    expect(registry.get("notes-plus")).toEqual(installed);
    expect(registry.isEnabled("notes-plus")).toBe(true);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.map((app) => app.id)).toEqual(["notes-plus"]);

    const returned = registry.get("notes-plus");
    returned?.manifest.permissions.push("network");
    if (returned) {
      returned.enabled = false;
    }
    expect(registry.get("notes-plus")?.manifest.permissions).toEqual([
      "storage",
    ]);
    expect(registry.isEnabled("notes-plus")).toBe(true);

    const stored = await registry.getPackage("notes-plus");
    expect(stored?.format).toBe("zip");
    expect(stored?.manifest).toEqual(pkg.manifest);
    expect(
      decoder.decode(stored?.files.get("app/index.html") ?? new Uint8Array()),
    ).toContain("Notes");
    expect(stored?.manifest).not.toBe(registry.get("notes-plus")?.manifest);

    unsubscribe();
    await registry.disable("notes-plus");
    expect(seen).toHaveLength(1);
  });

  it("rejects a second install of the same id without replacing its data", async () => {
    const registry = await createRegistry();
    await registry.install(makePackage());
    const replacement = makePackage(
      "notes-plus",
      "2.0.0",
      {},
      { "app/index.html": "replacement" },
    );
    expect(await rejectionCode(registry.install(replacement))).toBe(
      "already-installed",
    );
    expect(registry.get("notes-plus")?.manifest.version).toBe("1.0.0");
    expect(
      decoder.decode(
        (await registry.getPackage("notes-plus"))?.files.get(
          "app/index.html",
        ) ?? new Uint8Array(),
      ),
    ).not.toBe("replacement");
  });

  it("reserves built-in application ids", async () => {
    const registry = await createRegistry();
    for (const id of ["notepad", "settings", "fm"]) {
      expect(await rejectionCode(registry.install(makePackage(id)))).toBe(
        "reserved-id",
      );
      expect(registry.list()).toEqual([]);
    }
  });

  it("re-validates package manifest, paths, sizes and entry before installing", async () => {
    const registry = await createRegistry();
    const missingEntry = makePackage();
    (missingEntry.files as Map<string, Uint8Array>).delete("app/index.html");
    expect(await rejectionCode(registry.install(missingEntry))).toBe(
      "invalid-package",
    );

    const unsafe = makePackage();
    (unsafe.files as Map<string, Uint8Array>).set(
      "../escape.js",
      encoder.encode("bad"),
    );
    expect(await rejectionCode(registry.install(unsafe))).toBe(
      "invalid-package",
    );

    const badData = makePackage();
    (badData.files as Map<string, unknown>).set("assets/data.bin", "not bytes");
    expect(
      await rejectionCode(registry.install(badData as unknown as DappPackage)),
    ).toBe("invalid-package");

    const badManifest = makePackage("note-app", "1.0.0", { id: "Bad Id" });
    expect(await rejectionCode(registry.install(badManifest))).toBe(
      "invalid-package",
    );
    expect(registry.list()).toEqual([]);
  });

  it("updates only to a strictly newer version and keeps enabled/installed metadata", async () => {
    let clock = 100;
    const registry = await createRegistry({ now: () => clock });
    await registry.install(makePackage("notes-plus", "1.0.0-beta.1"));
    await registry.disable("notes-plus");
    clock = 250;
    const next = makePackage(
      "notes-plus",
      "1.0.0",
      { permissions: ["storage", "vfs.read"], title: "Notes 1.0" },
      { "app/index.html": "new package contents", "assets/new.txt": "new" },
    );
    const updated = await registry.update(next);
    expect(updated).toMatchObject({
      id: "notes-plus",
      enabled: false,
      installedAt: 100,
      updatedAt: 250,
    });
    expect(updated.manifest.version).toBe("1.0.0");
    expect(registry.get("notes-plus")?.manifest.title).toBe("Notes 1.0");
    expect(registry.isEnabled("notes-plus")).toBe(false);
    const stored = await registry.getPackage("notes-plus");
    expect(stored?.files.has("assets/new.txt")).toBe(true);
    expect(
      decoder.decode(stored?.files.get("app/index.html") ?? new Uint8Array()),
    ).toBe("new package contents");
  });

  it("rejects updates for missing apps and non-newer versions", async () => {
    const registry = await createRegistry();
    expect(
      await rejectionCode(registry.update(makePackage("absent", "1.0.0"))),
    ).toBe("not-installed");
    await registry.install(makePackage("notes-plus", "2.0.0"));
    for (const version of ["2.0.0", "1.9.9", "2.0.0+build.2"]) {
      expect(
        await rejectionCode(
          registry.update(makePackage("notes-plus", version)),
        ),
      ).toBe("not-newer");
    }
    expect(registry.get("notes-plus")?.manifest.version).toBe("2.0.0");
  });

  it("enables and disables installed apps and rejects unknown ids", async () => {
    let clock = 10;
    const registry = await createRegistry({ now: () => clock });
    await registry.install(makePackage());
    clock = 20;
    const disabled = await registry.disable("notes-plus");
    expect(disabled.enabled).toBe(false);
    expect(registry.isEnabled("notes-plus")).toBe(false);
    expect(disabled.updatedAt).toBe(20);
    clock = 30;
    const enabled = await registry.enable("notes-plus");
    expect(enabled.enabled).toBe(true);
    expect(registry.isEnabled("notes-plus")).toBe(true);
    expect(await rejectionCode(registry.disable("absent"))).toBe(
      "not-installed",
    );
    expect(
      await rejectionCode(
        registry.setEnabled("notes-plus", "yes" as unknown as boolean),
      ),
    ).toBe("invalid-argument");
  });

  it("uninstalls metadata, payload and app storage; absent ids return false", async () => {
    const registry = await createRegistry();
    await registry.install(makePackage());
    const storage = registry.storage("notes-plus");
    await storage.set("draft", { text: "keep" });

    expect(await registry.uninstall("notes-plus")).toBe(true);
    expect(registry.list()).toEqual([]);
    expect(registry.get("notes-plus")).toBeUndefined();
    expect(await registry.getPackage("notes-plus")).toBeUndefined();
    expect(registry.isEnabled("notes-plus")).toBe(false);
    await expect(storage.get("draft", "fallback")).rejects.toMatchObject({
      name: "DappStorageError",
      code: "not-installed",
    });
    expect(() => registry.storage("notes-plus")).toThrow(/is not installed/);
    expect(await registry.uninstall("notes-plus")).toBe(false);

    await registry.install(makePackage("notes-plus", "2.0.0"));
    expect(await registry.storage("notes-plus").get("draft", "fallback")).toBe(
      "fallback",
    );
  });

  it("survives reload: a new registry instance restores apps, state, payload and storage", async () => {
    const dbName = nextDbName();
    let clock = 100;
    const first = await createRegistry({ dbName, now: () => clock });
    await first.install(makePackage());
    clock = 200;
    await first.install(makePackage("clock-two", "3.4.5"));
    await first.disable("notes-plus");
    await first.storage("notes-plus").set("draft", { text: "persisted" });
    first.dispose();

    const second = await DappRegistry.create({ dbName });
    opened.push(second);
    expect(second.list().map((app) => app.id)).toEqual([
      "notes-plus",
      "clock-two",
    ]);
    expect(second.get("notes-plus")).toMatchObject({
      enabled: false,
      installedAt: 100,
    });
    expect(second.isEnabled("clock-two")).toBe(true);
    expect(
      decoder.decode(
        (await second.getPackage("notes-plus"))?.files.get("app/index.html") ??
          new Uint8Array(),
      ),
    ).toContain("Notes");
    expect(
      await second.storage("notes-plus").get("draft", { text: "missing" }),
    ).toEqual({ text: "persisted" });
  });

  it("skips corrupt installed metadata while loading valid apps", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dbName = nextDbName();
    const seed = await createRegistry({ dbName });
    await seed.install(makePackage("good-app"));
    seed.dispose();

    const db = await openDB(dbName, DAPP_DB_VERSION);
    await db.put(
      "apps",
      {
        id: "broken-app",
        manifest: { id: "broken-app", version: "not-semver" },
        format: "zip",
        enabled: true,
        installedAt: 1,
        updatedAt: 1,
      },
      "broken-app",
    );
    db.close();

    const registry = await DappRegistry.create({ dbName });
    opened.push(registry);
    expect(registry.list().map((app) => app.id)).toEqual(["good-app"]);
    expect(warn).toHaveBeenCalled();
  });

  it("reports corrupt payload and closed-registry states explicitly", async () => {
    const dbName = nextDbName();
    const registry = await createRegistry({ dbName });
    await registry.install(makePackage());
    registry.dispose();
    expect(() => registry.list()).not.toThrow();
    expect(await rejectionCode(registry.install(makePackage("another")))).toBe(
      "storage-unavailable",
    );

    const db = await openDB(dbName, DAPP_DB_VERSION);
    await db.delete("files", "notes-plus");
    db.close();
    const reopened = await DappRegistry.create({ dbName });
    opened.push(reopened);
    expect(await rejectionCode(reopened.getPackage("notes-plus"))).toBe(
      "corrupt-package",
    );
  });
});

describe("DappRegistry profile isolation", () => {
  it("uses separate databases and data for default and named profiles", async () => {
    const work = createProfile("Dapp Work");
    setActiveProfileId(work.id);
    const defaultDb = watchDb(profileDappDbName(DEFAULT_PROFILE_ID));
    const workDb = watchDb(profileDappDbName(work.id));
    expect(defaultDb).toBe("deskweb-dapps");
    expect(workDb).toBe(`deskweb-dapps-profile-${work.id}`);
    await deleteDatabase(defaultDb);
    await deleteDatabase(workDb);

    const personal = await createRegistry({ profileId: DEFAULT_PROFILE_ID });
    const business = await createRegistry({ profileId: work.id });
    await personal.install(makePackage("profile-app", "1.0.0"));
    await business.install(makePackage("profile-app", "2.0.0"));
    await personal.storage("profile-app").set("owner", "default");
    await business.storage("profile-app").set("owner", "work");

    expect((await personal.getPackage("profile-app"))?.manifest.version).toBe(
      "1.0.0",
    );
    expect((await business.getPackage("profile-app"))?.manifest.version).toBe(
      "2.0.0",
    );
    expect(await personal.storage("profile-app").get("owner", "missing")).toBe(
      "default",
    );
    expect(await business.storage("profile-app").get("owner", "missing")).toBe(
      "work",
    );

    await business.uninstall("profile-app");
    expect(business.list()).toEqual([]);
    expect(personal.list().map((app) => app.id)).toEqual(["profile-app"]);
  });

  it("removes a deleted profile's .dapp database", async () => {
    const work = createProfile("Dapp Delete");
    const workDb = watchDb(profileDappDbName(work.id));
    await deleteDatabase(workDb);
    const registry = await createRegistry({ profileId: work.id });
    await registry.install(makePackage("temp-app"));
    registry.dispose();
    const deleteSpy = vi.spyOn(indexedDB, "deleteDatabase");
    expect(deleteProfile(work.id)).toBe(true);
    expect(deleteSpy).toHaveBeenCalledWith(workDb);
  });
});
