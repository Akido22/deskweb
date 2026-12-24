/**
 * Permission-checking wrappers for every host service exposed to a .dapp.
 *
 * Each wrapper checks the permission on every call, before delegating to the
 * real service. A handle obtained before a revocation therefore stops working
 * immediately after the grant is revoked. These guards are the service layer
 * that the sandbox broker must use in step 4.
 */
import type { AppDialogs } from "../kernel/services";
import type { Vfs } from "../vfs";
import type { DappStorage } from "./app-storage";
import type { DappPermissionManager } from "./permissions";

export interface DappClipboard {
  readText(): Promise<string>;
  writeText(text: string): Promise<void>;
}

export interface DappNotifications {
  show(message: string): void;
}

export interface DappNetwork {
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

/** Host implementations supplied to the guards (and later to the broker). */
export interface DappHostServices {
  vfs: Vfs;
  storage: DappStorage;
  dialogs: AppDialogs;
  clipboard: DappClipboard;
  notifications: DappNotifications;
  network: DappNetwork;
}

/** Guarded services that a .dapp is allowed to call through the broker. */
export type DappGuardedServices = DappHostServices;

/** VFS facade: reads require vfs.read, mutations require vfs.write. */
export function guardVfs(
  permissions: DappPermissionManager,
  appId: string,
  vfs: Vfs,
): Vfs {
  return {
    async readFile(path) {
      permissions.assert(appId, "vfs.read");
      return vfs.readFile(path);
    },
    async readBinary(path) {
      permissions.assert(appId, "vfs.read");
      return vfs.readBinary(path);
    },
    async readBlob(path) {
      permissions.assert(appId, "vfs.read");
      return vfs.readBlob(path);
    },
    async exists(path) {
      permissions.assert(appId, "vfs.read");
      return vfs.exists(path);
    },
    async stat(path) {
      permissions.assert(appId, "vfs.read");
      return vfs.stat(path);
    },
    async ls(path) {
      permissions.assert(appId, "vfs.read");
      return vfs.ls(path);
    },
    async writeFile(path, content) {
      permissions.assert(appId, "vfs.write");
      return vfs.writeFile(path, content);
    },
    async writeBinary(path, content, options) {
      permissions.assert(appId, "vfs.write");
      return vfs.writeBinary(path, content, options);
    },
    async mkdir(path) {
      permissions.assert(appId, "vfs.write");
      return vfs.mkdir(path);
    },
    async rm(path, options) {
      permissions.assert(appId, "vfs.write");
      return vfs.rm(path, options);
    },
    async copy(source, destination) {
      permissions.assert(appId, "vfs.read");
      permissions.assert(appId, "vfs.write");
      return vfs.copy(source, destination);
    },
    async move(source, destination) {
      permissions.assert(appId, "vfs.read");
      permissions.assert(appId, "vfs.write");
      return vfs.move(source, destination);
    },
    normalize(input, cwd) {
      // Pure path parsing: no filesystem data is read or written.
      return vfs.normalize(input, cwd);
    },
    async exportJson() {
      permissions.assert(appId, "vfs.read");
      return vfs.exportJson();
    },
    async importJson(json) {
      permissions.assert(appId, "vfs.write");
      return vfs.importJson(json);
    },
    async clear() {
      permissions.assert(appId, "vfs.write");
      return vfs.clear();
    },
  };
}

/** Versioned app storage facade; every operation requires `storage`. */
export function guardStorage(
  permissions: DappPermissionManager,
  appId: string,
  storage: DappStorage,
): DappStorage {
  return {
    appId: storage.appId,
    namespace: storage.namespace,
    async get<T>(key: string, fallback: T): Promise<T> {
      permissions.assert(appId, "storage");
      return storage.get(key, fallback);
    },
    async set<T>(key: string, value: T): Promise<void> {
      permissions.assert(appId, "storage");
      return storage.set(key, value);
    },
    async remove(key: string): Promise<void> {
      permissions.assert(appId, "storage");
      return storage.remove(key);
    },
    async clear(): Promise<void> {
      permissions.assert(appId, "storage");
      return storage.clear();
    },
    async getVersion(): Promise<number> {
      permissions.assert(appId, "storage");
      return storage.getVersion();
    },
    async migrateTo(targetVersion, migrations): Promise<number> {
      permissions.assert(appId, "storage");
      return storage.migrateTo(targetVersion, migrations);
    },
  };
}

/** Host dialog facade; every dialog call requires `dialogs`. */
export function guardDialogs(
  permissions: DappPermissionManager,
  appId: string,
  dialogs: AppDialogs,
): AppDialogs {
  return {
    async confirm(options) {
      permissions.assert(appId, "dialogs");
      return dialogs.confirm(options);
    },
    async alert(options) {
      permissions.assert(appId, "dialogs");
      return dialogs.alert(options);
    },
    async prompt(options) {
      permissions.assert(appId, "dialogs");
      return dialogs.prompt(options);
    },
    async openFile(options) {
      permissions.assert(appId, "dialogs");
      return dialogs.openFile(options);
    },
    async saveFile(options) {
      permissions.assert(appId, "dialogs");
      return dialogs.saveFile(options);
    },
  };
}

/** Clipboard facade; reads and writes both require `clipboard`. */
export function guardClipboard(
  permissions: DappPermissionManager,
  appId: string,
  clipboard: DappClipboard,
): DappClipboard {
  return {
    async readText() {
      permissions.assert(appId, "clipboard");
      return clipboard.readText();
    },
    async writeText(text) {
      permissions.assert(appId, "clipboard");
      return clipboard.writeText(text);
    },
  };
}

/** Notification facade; showing a notification requires `notifications`. */
export function guardNotifications(
  permissions: DappPermissionManager,
  appId: string,
  notifications: DappNotifications,
): DappNotifications {
  return {
    show(message) {
      permissions.assert(appId, "notifications");
      notifications.show(message);
    },
  };
}

/** Network facade; every fetch requires an explicit `network` grant. */
export function guardNetwork(
  permissions: DappPermissionManager,
  appId: string,
  network: DappNetwork,
): DappNetwork {
  return {
    async fetch(input, init) {
      permissions.assert(appId, "network");
      return network.fetch(input, init);
    },
  };
}

/** Guard the complete host service bundle for one installed app. */
export function guardDappServices(
  permissions: DappPermissionManager,
  appId: string,
  host: DappHostServices,
): DappGuardedServices {
  return {
    vfs: guardVfs(permissions, appId, host.vfs),
    storage: guardStorage(permissions, appId, host.storage),
    dialogs: guardDialogs(permissions, appId, host.dialogs),
    clipboard: guardClipboard(permissions, appId, host.clipboard),
    notifications: guardNotifications(permissions, appId, host.notifications),
    network: guardNetwork(permissions, appId, host.network),
  };
}
