import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DAPP_PERMISSIONS,
  DappPermissionError,
  DappPermissionManager,
  DappRegistry,
  openDappDatabase,
  type DappManifest,
  type DappPackage,
  type DappPermission,
  type DappPermissionChange,
  type DappPermissionErrorCode,
} from "../src/dapps";
import {
  DEFAULT_PROFILE_ID,
  createProfile,
  profileDappDbName,
  setActiveProfileId,
} from "../src/profiles/store";

const encoder = new TextEncoder();
const ALL_PERMISSIONS = [...DAPP_PERMISSIONS];
let dbSequence = 0;
let registries: DappRegistry[] = [];
let managers: DappPermissionManager[] = [];
let createdDbs = new Set<string>();

function nextDbName(): string {
  dbSequence += 1;
  return `deskweb-dapp-permissions-test-${dbSequence}`;
}

function watchDb(name: string): string {
  createdDbs.add(name);
  return name;
}

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => resolve();
  });
}

function makePackage(
  id = "notes-plus",
  version = "1.0.0",
  permissions: DappPermission[] = ALL_PERMISSIONS,
): DappPackage {
  const manifest: DappManifest = {
    id,
    version,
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

async function createRegistry(dbName = nextDbName()): Promise<DappRegistry> {
  watchDb(dbName);
  const registry = await DappRegistry.create({ dbName });
  registries.push(registry);
  return registry;
}

async function setup(permissions: DappPermission[] = ALL_PERMISSIONS): Promise<{
  registry: DappRegistry;
  manager: DappPermissionManager;
  id: string;
}> {
  const registry = await createRegistry();
  const id = "notes-plus";
  await registry.install(makePackage(id, "1.0.0", permissions));
  const manager = await DappPermissionManager.create(registry);
  managers.push(manager);
  return { registry, manager, id };
}

async function rejectionCode(
  promise: Promise<unknown>,
): Promise<DappPermissionErrorCode | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DappPermissionError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

function syncErrorCode(
  run: () => unknown,
): DappPermissionErrorCode | undefined {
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

beforeEach(() => {
  localStorage.clear();
  registries = [];
  managers = [];
  createdDbs = new Set<string>();
});

afterEach(async () => {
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

describe("DappPermissionManager requests and grants", () => {
  it("starts without grants and returns pending manifest permissions without approving them", async () => {
    const { manager, id } = await setup();
    expect(manager.getRequested(id)).toEqual(ALL_PERMISSIONS);
    expect(manager.getGranted(id)).toEqual([]);
    expect(manager.pending(id)).toEqual(ALL_PERMISSIONS);
    for (const permission of ALL_PERMISSIONS) {
      expect(manager.isGranted(id, permission)).toBe(false);
    }

    expect(manager.request(id)).toEqual(ALL_PERMISSIONS);
    expect(manager.request(id, ["vfs.read", "network"])).toEqual([
      "vfs.read",
      "network",
    ]);
    expect(manager.isGranted(id, "vfs.read")).toBe(false);
    expect(manager.isGranted(id, "network")).toBe(false);
    expect(manager.getGranted(id)).toEqual([]);
  });

  it("rejects permissions the manifest did not request and unknown permissions", async () => {
    const { manager, id } = await setup(["vfs.read"]);
    expect(syncErrorCode(() => manager.request(id, ["network"]))).toBe(
      "not-requested",
    );
    expect(await rejectionCode(manager.grant(id, ["network"]))).toBe(
      "not-requested",
    );
    expect(
      syncErrorCode(() =>
        manager.request(id, ["shell.exec" as unknown as DappPermission]),
      ),
    ).toBe("invalid-permission");
    expect(
      await rejectionCode(
        manager.grant(id, ["shell.exec" as unknown as DappPermission]),
      ),
    ).toBe("invalid-permission");
    expect(syncErrorCode(() => manager.request("missing"))).toBe(
      "app-not-installed",
    );
    expect(await rejectionCode(manager.grant("missing", ["vfs.read"]))).toBe(
      "app-not-installed",
    );
    expect(manager.getGranted(id)).toEqual([]);
  });

  it("grants only explicitly approved permissions and never implies network", async () => {
    const changes: DappPermissionChange[] = [];
    const { manager, id } = await setup();
    manager.subscribe((change) => changes.push(change));

    expect(await manager.grant(id, ["vfs.read", "clipboard"])).toEqual([
      "vfs.read",
      "clipboard",
    ]);
    expect(manager.isGranted(id, "vfs.read")).toBe(true);
    expect(manager.isGranted(id, "clipboard")).toBe(true);
    expect(manager.isGranted(id, "network")).toBe(false);
    expect(manager.isGranted(id, "vfs.write")).toBe(false);
    expect(manager.pending(id)).toEqual([
      "vfs.write",
      "dialogs",
      "storage",
      "notifications",
      "network",
    ]);
    expect(manager.request(id, ["vfs.read", "network"])).toEqual(["network"]);
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      appId: id,
      reason: "grant",
      granted: ["vfs.read", "clipboard"],
      revoked: [],
    });

    expect(await manager.grant(id, ["network"])).toEqual([
      "vfs.read",
      "clipboard",
      "network",
    ]);
    expect(manager.isGranted(id, "network")).toBe(true);
    expect(await manager.grant(id, ["vfs.read"])).toEqual([
      "vfs.read",
      "clipboard",
      "network",
    ]);
    expect(changes).toHaveLength(2);
  });
});

describe("DappPermissionManager revocation and persistence", () => {
  it("revokes/denies per permission or all at once and updates guards immediately", async () => {
    const changes: DappPermissionChange[] = [];
    const { manager, id } = await setup();
    manager.subscribe((change) => changes.push(change));
    await manager.grant(id, ["vfs.read", "storage", "clipboard", "network"]);

    expect(await manager.revoke(id, "clipboard")).toBe(true);
    expect(manager.isGranted(id, "clipboard")).toBe(false);
    expect(await manager.revoke(id, "clipboard")).toBe(false);
    expect(syncErrorCode(() => manager.assert(id, "clipboard"))).toBe(
      "permission-denied",
    );
    expect(syncErrorCode(() => manager.assert(id, "storage"))).toBeUndefined();

    await manager.deny(id, ["storage"]);
    expect(manager.isGranted(id, "storage")).toBe(false);
    expect(manager.getGranted(id)).toEqual(["vfs.read", "network"]);
    expect(await manager.revokeAll(id)).toBe(2);
    expect(manager.getGranted(id)).toEqual([]);
    expect(manager.isGranted(id, "vfs.read")).toBe(false);
    expect(manager.isGranted(id, "network")).toBe(false);
    expect(changes.map((change) => change.reason)).toEqual([
      "grant",
      "revoke",
      "deny",
      "revoke-all",
    ]);

    expect(syncErrorCode(() => manager.assert(id, "network"))).toBe(
      "permission-denied",
    );
    manager.dispose();
    expect(syncErrorCode(() => manager.assert(id, "network"))).toBe(
      "storage-unavailable",
    );
  });

  it("persists grants across a manager and registry reload", async () => {
    const dbName = nextDbName();
    const registry = await createRegistry(dbName);
    const id = "notes-plus";
    await registry.install(makePackage(id));
    const first = await DappPermissionManager.create(registry);
    await first.grant(id, ["vfs.read", "clipboard", "network"]);
    first.dispose();
    registry.dispose();

    const reopened = await DappRegistry.create({ dbName });
    registries.push(reopened);
    const second = await DappPermissionManager.create(reopened);
    managers.push(second);
    expect(second.getGranted(id)).toEqual(["vfs.read", "clipboard", "network"]);
    expect(second.isGranted(id, "network")).toBe(true);
    await second.revoke(id, "network");
    second.dispose();

    const third = await DappPermissionManager.create(reopened);
    managers.push(third);
    expect(third.getGranted(id)).toEqual(["vfs.read", "clipboard"]);
    expect(third.isGranted(id, "network")).toBe(false);
  });

  it("prunes grants when an update removes a permission or an app is uninstalled", async () => {
    const { registry, manager, id } = await setup([
      "vfs.read",
      "storage",
      "network",
    ]);
    await manager.grant(id, ["vfs.read", "storage", "network"]);
    expect(manager.getGranted(id)).toEqual(["vfs.read", "storage", "network"]);

    await registry.update(makePackage(id, "2.0.0", ["vfs.read", "network"]));
    expect(manager.isGranted(id, "storage")).toBe(false);
    expect(manager.getGranted(id)).toEqual(["vfs.read", "network"]);
    await manager.sync();

    await registry.update(
      makePackage(id, "3.0.0", ["vfs.read", "storage", "network"]),
    );
    expect(manager.isGranted(id, "storage")).toBe(false);
    expect(manager.getGranted(id)).toEqual(["vfs.read", "network"]);

    await registry.uninstall(id);
    expect(manager.getGranted(id)).toEqual([]);
    expect(manager.isGranted(id, "vfs.read")).toBe(false);
    await manager.sync();
    await registry.install(
      makePackage(id, "4.0.0", ["vfs.read", "storage", "network"]),
    );
    expect(manager.getGranted(id)).toEqual([]);
    expect(manager.isGranted(id, "vfs.read")).toBe(false);
    expect(manager.isGranted(id, "network")).toBe(false);
  });

  it("keeps grants isolated between profile databases", async () => {
    const work = createProfile("Permission Work");
    watchDb(profileDappDbName(DEFAULT_PROFILE_ID));
    watchDb(profileDappDbName(work.id));
    await deleteDatabase(profileDappDbName(DEFAULT_PROFILE_ID));
    await deleteDatabase(profileDappDbName(work.id));

    setActiveProfileId(work.id);
    const personal = await createRegistry(
      profileDappDbName(DEFAULT_PROFILE_ID),
    );
    const business = await createRegistry(profileDappDbName(work.id));
    await personal.install(makePackage("profile-app", "1.0.0"));
    await business.install(makePackage("profile-app", "1.0.0"));
    const personalPermissions = await DappPermissionManager.create(personal);
    const businessPermissions = await DappPermissionManager.create(business);
    managers.push(personalPermissions, businessPermissions);

    await personalPermissions.grant("profile-app", ["vfs.read"]);
    await businessPermissions.grant("profile-app", ["clipboard"]);
    expect(personalPermissions.getGranted("profile-app")).toEqual(["vfs.read"]);
    expect(businessPermissions.getGranted("profile-app")).toEqual([
      "clipboard",
    ]);
    expect(personalPermissions.isGranted("profile-app", "clipboard")).toBe(
      false,
    );
    expect(businessPermissions.isGranted("profile-app", "vfs.read")).toBe(
      false,
    );
  });

  it("ignores invalid persisted permission records", async () => {
    const registry = await createRegistry();
    const id = "notes-plus";
    await registry.install(makePackage(id));
    const db = await openDappDatabase(registry.dbName);
    await db.put("permissions", { version: 1, granted: ["shell.exec"] }, id);
    await db.put(
      "permissions",
      { version: 2, granted: ["vfs.read"] },
      "another-app",
    );
    db.close();

    const manager = await DappPermissionManager.create(registry);
    managers.push(manager);
    expect(manager.getGranted(id)).toEqual([]);
    expect(manager.getGranted("another-app")).toEqual([]);
  });
});
