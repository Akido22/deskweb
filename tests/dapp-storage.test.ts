import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DAPP_STORAGE_MAX_KEYS,
  DAPP_STORAGE_VERSION,
  DappRegistry,
  DappStorageError,
  dappStorageNamespace,
  type DappManifest,
  type DappPackage,
  type DappStorage,
  type DappStorageErrorCode,
} from "../src/dapps";

const encoder = new TextEncoder();
let dbSequence = 0;
let opened: DappRegistry[] = [];
let createdDbs = new Set<string>();

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-dapp-storage-test-${dbSequence}`;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

async function rejectionCode(
  promise: Promise<unknown>,
): Promise<DappStorageErrorCode | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DappStorageError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

function makePackage(id = "notes-plus", version = "1.0.0"): DappPackage {
  const manifest: DappManifest = {
    id,
    version,
    icon: "📝",
    permissions: ["storage"],
    entry: "app/index.html",
  };
  return {
    format: "json",
    manifest,
    files: new Map([["app/index.html", encoder.encode("<p>App</p>")]]),
  };
}

async function createRegistry(dbName = nextDbName()): Promise<DappRegistry> {
  createdDbs.add(dbName);
  const registry = await DappRegistry.create({ dbName });
  opened.push(registry);
  return registry;
}

async function setupStorage(appId = "notes-plus"): Promise<DappStorage> {
  const registry = await createRegistry();
  await registry.install(makePackage(appId));
  return registry.storage(appId);
}

beforeEach(() => {
  localStorage.clear();
  opened = [];
  createdDbs = new Set<string>();
});

afterEach(async () => {
  for (const registry of opened) {
    registry.dispose();
  }
  for (const dbName of createdDbs) {
    await deleteDatabase(dbName);
  }
  localStorage.clear();
});

describe("versioned per-app storage", () => {
  it("exposes a stable namespace and provides defaults before the first write", async () => {
    const storage = await setupStorage();
    expect(storage.appId).toBe("notes-plus");
    expect(storage.namespace).toBe("deskweb.dapp.notes-plus");
    expect(storage.namespace).toBe(dappStorageNamespace("notes-plus"));
    expect(await storage.getVersion()).toBe(DAPP_STORAGE_VERSION);
    expect(await storage.get("missing", { fallback: true })).toEqual({
      fallback: true,
    });
  });

  it("round-trips JSON values defensively and removes/clears them", async () => {
    const storage = await setupStorage();
    const value = { items: [1, 2], nested: { ok: true } };
    await storage.set("prefs", value);
    value.items.push(3);
    value.nested.ok = false;
    expect(await storage.get("prefs", null)).toEqual({
      items: [1, 2],
      nested: { ok: true },
    });

    const firstRead = await storage.get<{ items: number[] }>("prefs", {
      items: [],
    });
    firstRead.items.push(99);
    expect(await storage.get("prefs", null)).toEqual({
      items: [1, 2],
      nested: { ok: true },
    });

    await storage.remove("prefs");
    expect(await storage.get("prefs", "gone")).toBe("gone");
    await storage.remove("prefs");

    await storage.set("a", 1);
    await storage.set("b", 2);
    expect(await storage.get("a", 0)).toBe(1);
    await storage.clear();
    expect(await storage.get("a", 0)).toBe(0);
    expect(await storage.get("b", 0)).toBe(0);
    expect(await storage.getVersion()).toBe(DAPP_STORAGE_VERSION);
  });

  it("rejects unsafe keys and non-JSON values without writing", async () => {
    const storage = await setupStorage();
    for (const key of [
      "",
      ".hidden",
      "__proto__",
      "constructor",
      "has space",
      "a/b",
      "a".repeat(129),
    ]) {
      expect(await rejectionCode(storage.set(key, 1))).toBe("invalid-key");
      expect(await rejectionCode(storage.get(key, 0))).toBe("invalid-key");
      expect(await rejectionCode(storage.remove(key))).toBe("invalid-key");
    }

    expect(await rejectionCode(storage.set("missing", undefined))).toBe(
      "invalid-value",
    );
    expect(await rejectionCode(storage.set("big", 1n))).toBe("invalid-value");
    const cyclic: Record<string, unknown> = {};
    cyclic["self"] = cyclic;
    expect(await rejectionCode(storage.set("cyclic", cyclic))).toBe(
      "invalid-value",
    );
    expect(await storage.get("missing", "fallback")).toBe("fallback");
    expect(await storage.get("big", "fallback")).toBe("fallback");
  });

  it("isolates keys by application even in the same profile", async () => {
    const registry = await createRegistry();
    await registry.install(makePackage("app-one"));
    await registry.install(makePackage("app-two"));
    const one = registry.storage("app-one");
    const two = registry.storage("app-two");
    expect(one.namespace).not.toBe(two.namespace);

    await one.set("shared", "one");
    await two.set("shared", "two");
    await one.set("only-one", true);
    expect(await one.get("shared", "")).toBe("one");
    expect(await two.get("shared", "")).toBe("two");
    expect(await two.get("only-one", false)).toBe(false);

    await one.clear();
    expect(await one.get("shared", "missing")).toBe("missing");
    expect(await two.get("shared", "missing")).toBe("two");
  });

  it("enforces the key-count limit without corrupting the stored record", async () => {
    const storage = await setupStorage();
    const values: Record<string, number> = {};
    for (let index = 0; index < DAPP_STORAGE_MAX_KEYS; index += 1) {
      values[`key${index}`] = index;
    }
    expect(
      await storage.migrateTo(2, [{ from: 1, to: 2, migrate: () => values }]),
    ).toBe(2);
    expect(await rejectionCode(storage.set("overflow", true))).toBe(
      "limit-exceeded",
    );
    expect(await storage.get("key0", -1)).toBe(0);
    expect(await storage.getVersion()).toBe(2);
  });

  it("persists values, schema version and clear-state across registry reload", async () => {
    const dbName = nextDbName();
    const first = await createRegistry(dbName);
    await first.install(makePackage());
    const storage = first.storage("notes-plus");
    await storage.set("draft", { text: "persisted" });
    await storage.migrateTo(2, [
      {
        from: 1,
        to: 2,
        migrate: (values) => ({ ...values, migrated: true }),
      },
    ]);
    first.dispose();

    const second = await DappRegistry.create({ dbName });
    opened.push(second);
    const reopened = second.storage("notes-plus");
    expect(await reopened.getVersion()).toBe(2);
    expect(await reopened.get("draft", null)).toEqual({ text: "persisted" });
    expect(await reopened.get("migrated", false)).toBe(true);
  });
});

describe("per-app storage migrations", () => {
  it("runs explicit multi-step migrations once and persists the new version", async () => {
    const dbName = nextDbName();
    const first = await createRegistry(dbName);
    await first.install(makePackage());
    const storage = first.storage("notes-plus");
    await storage.set("profile", { name: "ada" });

    const version = await storage.migrateTo(3, [
      {
        from: 1,
        to: 2,
        migrate: (values) => {
          const profile = values["profile"] as { name: string };
          return { ...values, profile: { name: profile.name.toUpperCase() } };
        },
      },
      {
        from: 2,
        to: 3,
        migrate: (values) => ({ ...values, tags: ["migrated"] }),
      },
    ]);
    expect(version).toBe(3);
    expect(await storage.getVersion()).toBe(3);
    expect(await storage.get("profile", null)).toEqual({ name: "ADA" });
    expect(await storage.get("tags", [])).toEqual(["migrated"]);

    let called = 0;
    expect(
      await storage.migrateTo(3, [
        {
          from: 3,
          to: 4,
          migrate: (values) => {
            called += 1;
            return values;
          },
        },
      ]),
    ).toBe(3);
    expect(called).toBe(0);

    first.dispose();
    const second = await DappRegistry.create({ dbName });
    opened.push(second);
    const reopened = second.storage("notes-plus");
    expect(await reopened.getVersion()).toBe(3);
    expect(await reopened.get("profile", null)).toEqual({ name: "ADA" });
  });

  it("rejects missing, invalid and downgrade targets without changing data", async () => {
    const storage = await setupStorage();
    await storage.set("count", 1);

    expect(await rejectionCode(storage.migrateTo(0, []))).toBe(
      "invalid-version",
    );
    expect(await rejectionCode(storage.migrateTo(2, []))).toBe("no-migration");
    expect(
      await rejectionCode(
        storage.migrateTo(2, [{ from: 1, to: 3, migrate: (values) => values }]),
      ),
    ).toBe("migration-failed");
    expect(await storage.getVersion()).toBe(1);
    expect(await storage.get("count", 0)).toBe(1);
    expect(await storage.migrateTo(1, [])).toBe(1);

    expect(
      await storage.migrateTo(2, [
        { from: 1, to: 2, migrate: (values) => ({ ...values, count: 2 }) },
      ]),
    ).toBe(2);
    expect(await rejectionCode(storage.migrateTo(1, []))).toBe("downgrade");
    expect(await storage.getVersion()).toBe(2);
    expect(await storage.get("count", 0)).toBe(2);
  });

  it("rolls back all steps when a migration throws or returns an invalid value", async () => {
    const storage = await setupStorage();
    await storage.set("count", 1);

    expect(
      await rejectionCode(
        storage.migrateTo(3, [
          {
            from: 1,
            to: 2,
            migrate: (values) => ({ ...values, count: 2 }),
          },
          {
            from: 2,
            to: 3,
            migrate: () => {
              throw new Error("broken migration");
            },
          },
        ]),
      ),
    ).toBe("migration-failed");
    expect(await storage.getVersion()).toBe(1);
    expect(await storage.get("count", 0)).toBe(1);

    expect(
      await rejectionCode(
        storage.migrateTo(2, [
          {
            from: 1,
            to: 2,
            migrate: () => [],
          },
        ]),
      ),
    ).toBe("migration-failed");
    expect(await storage.getVersion()).toBe(1);
    expect(await storage.get("count", 0)).toBe(1);

    expect(
      await rejectionCode(
        storage.migrateTo(2, [
          {
            from: 1,
            to: 2,
            migrate: async (values) => values,
          },
        ]),
      ),
    ).toBe("migration-failed");
    expect(await storage.getVersion()).toBe(1);
    expect(await storage.get("count", 0)).toBe(1);

    expect(
      await rejectionCode(
        storage.migrateTo(2, [
          {
            from: 1,
            to: 2,
            migrate: () => ({ "bad key": true }),
          },
        ]),
      ),
    ).toBe("migration-failed");
    expect(await storage.getVersion()).toBe(1);
  });
});
