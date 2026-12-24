/**
 * Per-profile permission grants for installed .dapp applications.
 *
 * A manifest permission is only a request. Grants live in the same IndexedDB
 * database as the registry, start empty, and are checked against the current
 * manifest on every query. Network is never implied by another permission or
 * by a manifest entry: it needs its own explicit grant.
 */
import type { IDBPDatabase } from "idb";
import { DAPP_PERMISSIONS_STORE, openDappDatabase } from "./db";
import {
  DAPP_PERMISSIONS,
  isDappPermission,
  isValidDappId,
  type DappPermission,
} from "./manifest";
import type { DappRegistry, InstalledDapp } from "./registry";

export const DAPP_PERMISSION_RECORD_VERSION = 1;

export type DappPermissionErrorCode =
  | "invalid-app-id"
  | "invalid-permission"
  | "app-not-installed"
  | "not-requested"
  | "permission-denied"
  | "storage-unavailable"
  | "storage-failed";

export class DappPermissionError extends Error {
  readonly code: DappPermissionErrorCode;
  readonly appId?: string;
  readonly permission?: DappPermission;

  constructor(
    code: DappPermissionErrorCode,
    message: string,
    options?: {
      cause?: unknown;
      appId?: string;
      permission?: DappPermission;
    },
  ) {
    super(`[dapp-permissions] ${message}`, { cause: options?.cause });
    this.name = "DappPermissionError";
    this.code = code;
    if (options?.appId !== undefined) {
      this.appId = options.appId;
    }
    if (options?.permission !== undefined) {
      this.permission = options.permission;
    }
  }
}

export type DappPermissionChangeReason =
  "grant" | "deny" | "revoke" | "revoke-all" | "sync";

export interface DappPermissionChange {
  appId: string;
  reason: DappPermissionChangeReason;
  /** Newly granted permissions for `grant`; empty for revocations. */
  granted: readonly DappPermission[];
  /** Permissions removed by this change. */
  revoked: readonly DappPermission[];
  /** Complete current grant list after the change. */
  current: readonly DappPermission[];
}

export type DappPermissionListener = (change: DappPermissionChange) => void;

interface StoredPermissionRecord {
  version: typeof DAPP_PERMISSION_RECORD_VERSION;
  granted: DappPermission[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(
  code: DappPermissionErrorCode,
  message: string,
  options?: {
    cause?: unknown;
    appId?: string;
    permission?: DappPermission;
  },
): never {
  throw new DappPermissionError(code, message, options);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wrapStorageError(error: unknown): DappPermissionError {
  if (error instanceof DappPermissionError) {
    return error;
  }
  return new DappPermissionError(
    "storage-failed",
    `permission storage operation failed: ${describeError(error)}`,
    { cause: error },
  );
}

function readStoredRecord(value: unknown): DappPermission[] | null {
  if (
    !isRecord(value) ||
    value["version"] !== DAPP_PERMISSION_RECORD_VERSION ||
    !Array.isArray(value["granted"])
  ) {
    return null;
  }
  const permissions: DappPermission[] = [];
  const seen = new Set<DappPermission>();
  for (const entry of value["granted"]) {
    if (!isDappPermission(entry)) {
      return null;
    }
    if (!seen.has(entry)) {
      seen.add(entry);
      permissions.push(entry);
    }
  }
  return permissions;
}

function normalizePermissions(
  permissions: readonly unknown[],
): DappPermission[] {
  if (!Array.isArray(permissions)) {
    fail("invalid-permission", "permissions must be an array");
  }
  const normalized: DappPermission[] = [];
  const seen = new Set<DappPermission>();
  for (const permission of permissions) {
    if (!isDappPermission(permission)) {
      fail(
        "invalid-permission",
        `"${String(permission)}" is not a known .dapp permission`,
      );
    }
    if (!seen.has(permission)) {
      seen.add(permission);
      normalized.push(permission);
    }
  }
  return normalized;
}

/**
 * Canonical, deterministic order used by getGranted()/events.
 * This is intentionally the manifest whitelist order.
 */
function canonical(permissions: Iterable<DappPermission>): DappPermission[] {
  const set = new Set(permissions);
  return DAPP_PERMISSIONS.filter((permission) => set.has(permission));
}

/**
 * Permission state for one profile. Create it with `create(registry)`; dispose
 * it together with the registry when the window closes.
 */
export class DappPermissionManager {
  private readonly grants: Map<string, Set<DappPermission>>;
  private readonly listeners = new Set<DappPermissionListener>();
  private readonly unsubscribeRegistry: () => void;
  private disposed = false;

  private constructor(
    private readonly registry: DappRegistry,
    private readonly db: IDBPDatabase,
    grants: Map<string, Set<DappPermission>>,
  ) {
    this.grants = grants;
    this.unsubscribeRegistry = registry.subscribe(() => {
      void this.sync().catch((error: unknown) => {
        console.warn(
          `[dapp-permissions] Could not prune grants after registry change: ${describeError(error)}`,
        );
      });
    });
  }

  /** Open the registry's profile database and load persisted grants. */
  static async create(registry: DappRegistry): Promise<DappPermissionManager> {
    let db: IDBPDatabase;
    try {
      db = await openDappDatabase(registry.dbName);
    } catch (error) {
      throw new DappPermissionError(
        "storage-unavailable",
        `could not open the permission store: ${describeError(error)}`,
        { cause: error },
      );
    }
    const grants = new Map<string, Set<DappPermission>>();
    try {
      const tx = db.transaction(DAPP_PERMISSIONS_STORE, "readonly");
      const store = tx.objectStore(DAPP_PERMISSIONS_STORE);
      const keys = await store.getAllKeys();
      const values = await store.getAll();
      await tx.done;
      for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index];
        const permissions = readStoredRecord(values[index]);
        if (
          typeof key === "string" &&
          isValidDappId(key) &&
          permissions !== null &&
          permissions.length > 0
        ) {
          grants.set(key, new Set(permissions));
        }
      }
    } catch (error) {
      db.close();
      throw new DappPermissionError(
        "storage-unavailable",
        `could not read permission grants: ${describeError(error)}`,
        { cause: error },
      );
    }
    const manager = new DappPermissionManager(registry, db, grants);
    try {
      await manager.sync();
    } catch (error) {
      console.warn(
        `[dapp-permissions] Could not prune stale grants during load: ${describeError(error)}`,
      );
    }
    return manager;
  }

  /** Permissions requested by the current manifest (never a grant). */
  getRequested(appId: string): DappPermission[] {
    const installed = this.registry.get(appId);
    return installed ? [...installed.manifest.permissions] : [];
  }

  /** Permissions currently granted to the app. */
  getGranted(appId: string): DappPermission[] {
    const installed = this.registry.get(appId);
    const granted = this.grants.get(appId);
    if (!installed || !granted) {
      return [];
    }
    const requested = new Set(installed.manifest.permissions);
    return canonical(
      Array.from(granted).filter((permission) => requested.has(permission)),
    );
  }

  /** Permissions the manifest asks for but the user has not granted yet. */
  pending(appId: string): DappPermission[] {
    const granted = new Set(this.getGranted(appId));
    return this.getRequested(appId).filter(
      (permission) => !granted.has(permission),
    );
  }

  isGranted(appId: string, permission: DappPermission): boolean {
    if (!isDappPermission(permission)) {
      return false;
    }
    const installed = this.registry.get(appId);
    return (
      installed?.manifest.permissions.includes(permission) === true &&
      this.grants.get(appId)?.has(permission) === true
    );
  }

  /**
   * Validate a permission request and return the subset that still needs a
   * user decision. This never grants anything. With no argument it returns
   * every pending permission requested by the manifest.
   */
  request(
    appId: string,
    permissions?: readonly DappPermission[],
  ): DappPermission[] {
    const installed = this.installed(appId);
    const requested = new Set(installed.manifest.permissions);
    const selected =
      permissions === undefined
        ? [...installed.manifest.permissions]
        : normalizePermissions(permissions);
    for (const permission of selected) {
      if (!requested.has(permission)) {
        fail(
          "not-requested",
          `application "${appId}" did not request permission "${permission}"`,
          { appId, permission },
        );
      }
    }
    const granted = this.grants.get(appId);
    return selected.filter((permission) => !granted?.has(permission));
  }

  /**
   * Apply an explicit user approval. Only permissions listed in the current
   * manifest can be granted; write failure leaves the previous grants intact.
   */
  async grant(
    appId: string,
    permissions: readonly DappPermission[],
  ): Promise<DappPermission[]> {
    this.assertOpen();
    const installed = this.installed(appId);
    const requested = new Set(installed.manifest.permissions);
    const selected = normalizePermissions(permissions);
    for (const permission of selected) {
      if (!requested.has(permission)) {
        fail(
          "not-requested",
          `application "${appId}" did not request permission "${permission}"`,
          { appId, permission },
        );
      }
    }
    const previous = this.grants.get(appId);
    const next = new Set(previous ?? []);
    const added = selected.filter((permission) => !next.has(permission));
    if (added.length === 0) {
      return this.getGranted(appId);
    }
    for (const permission of added) {
      next.add(permission);
    }
    try {
      await this.persist(appId, next);
    } catch (error) {
      throw wrapStorageError(error);
    }
    this.grants.set(appId, next);
    const current = this.getGranted(appId);
    this.notify({
      appId,
      reason: "grant",
      granted: added,
      revoked: [],
      current,
    });
    return current;
  }

  /** Explicitly refuse a permission request (also removes an existing grant). */
  async deny(
    appId: string,
    permissions: readonly DappPermission[],
  ): Promise<void> {
    this.assertOpen();
    this.installed(appId);
    await this.removeGranted(appId, normalizePermissions(permissions), "deny");
  }

  /** Remove one grant. Returns true only when that grant existed. */
  async revoke(appId: string, permission: DappPermission): Promise<boolean> {
    this.assertOpen();
    this.installed(appId);
    const [selected] = normalizePermissions([permission]);
    if (!selected) {
      return false;
    }
    const removed = await this.removeGranted(appId, [selected], "revoke");
    return removed.length > 0;
  }

  /** Remove every grant for an installed app. */
  async revokeAll(appId: string): Promise<number> {
    this.assertOpen();
    this.installed(appId);
    const granted = this.grants.get(appId);
    if (!granted || granted.size === 0) {
      return 0;
    }
    const removed = canonical(granted);
    this.grants.delete(appId);
    try {
      await this.persist(appId, []);
    } catch (error) {
      this.notify({
        appId,
        reason: "revoke-all",
        granted: [],
        revoked: removed,
        current: [],
      });
      throw wrapStorageError(error);
    }
    this.notify({
      appId,
      reason: "revoke-all",
      granted: [],
      revoked: removed,
      current: [],
    });
    return removed.length;
  }

  /**
   * Throw `permission-denied` unless the current app manifest and an explicit
   * grant both allow this permission. Service guards call it on every call.
   */
  assert(appId: string, permission: DappPermission): void {
    this.assertOpen();
    if (!isDappPermission(permission)) {
      fail(
        "invalid-permission",
        `"${String(permission)}" is not a known .dapp permission`,
        { appId },
      );
    }
    const installed = this.registry.get(appId);
    if (!installed) {
      fail("app-not-installed", `application "${appId}" is not installed`, {
        appId,
        permission,
      });
    }
    if (!this.isGranted(appId, permission)) {
      fail(
        "permission-denied",
        `application "${appId}" has no granted "${permission}" permission`,
        { appId, permission },
      );
    }
  }

  subscribe(listener: DappPermissionListener): () => void {
    this.assertOpen();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Reconcile grants with the current registry: uninstalled apps and
   * permissions no longer requested by an updated manifest lose their grants.
   * Idempotent; safe to call after any registry change.
   */
  async sync(): Promise<void> {
    this.assertOpen();
    const changes: Array<{
      appId: string;
      revoked: DappPermission[];
      current: DappPermission[];
    }> = [];
    for (const [appId, granted] of Array.from(this.grants.entries())) {
      const installed = this.registry.get(appId);
      const allowed = new Set(installed?.manifest.permissions ?? []);
      const revoked = canonical(
        Array.from(granted).filter((permission) => !allowed.has(permission)),
      );
      if (revoked.length === 0) {
        continue;
      }
      for (const permission of revoked) {
        granted.delete(permission);
      }
      if (granted.size === 0) {
        this.grants.delete(appId);
      }
      changes.push({
        appId,
        revoked,
        current: this.getGranted(appId),
      });
    }
    for (const change of changes) {
      try {
        await this.persist(change.appId, change.current);
      } catch (error) {
        // Memory is already restricted (and isGranted re-checks the manifest),
        // so a failed cleanup cannot authorize a removed permission.
        console.warn(
          `[dapp-permissions] Could not persist grant cleanup for "${change.appId}": ${describeError(error)}`,
        );
      }
      this.notify({
        appId: change.appId,
        reason: "sync",
        granted: [],
        revoked: change.revoked,
        current: change.current,
      });
    }
  }

  /** Unsubscribe from the registry and close the permission DB connection. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.unsubscribeRegistry();
    this.listeners.clear();
    this.db.close();
  }

  private installed(appId: string): InstalledDapp {
    if (!isValidDappId(appId)) {
      fail("invalid-app-id", `invalid application id "${appId}"`, { appId });
    }
    const installed = this.registry.get(appId);
    if (!installed) {
      fail("app-not-installed", `application "${appId}" is not installed`, {
        appId,
      });
    }
    return installed;
  }

  private async removeGranted(
    appId: string,
    selected: DappPermission[],
    reason: "deny" | "revoke",
  ): Promise<DappPermission[]> {
    const granted = this.grants.get(appId);
    if (!granted) {
      return [];
    }
    const removed = canonical(
      selected.filter((permission) => granted.has(permission)),
    );
    if (removed.length === 0) {
      return [];
    }
    for (const permission of removed) {
      granted.delete(permission);
    }
    if (granted.size === 0) {
      this.grants.delete(appId);
    }
    const current = this.getGranted(appId);
    try {
      await this.persist(appId, current);
    } catch (error) {
      this.notify({ appId, reason, granted: [], revoked: removed, current });
      throw wrapStorageError(error);
    }
    this.notify({ appId, reason, granted: [], revoked: removed, current });
    return removed;
  }

  private async persist(
    appId: string,
    permissions: Iterable<DappPermission>,
  ): Promise<void> {
    const granted = canonical(permissions);
    if (granted.length === 0) {
      await this.db.delete(DAPP_PERMISSIONS_STORE, appId);
      return;
    }
    const record: StoredPermissionRecord = {
      version: DAPP_PERMISSION_RECORD_VERSION,
      granted,
    };
    await this.db.put(DAPP_PERMISSIONS_STORE, record, appId);
  }

  private notify(change: DappPermissionChange): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener({
          ...change,
          granted: [...change.granted],
          revoked: [...change.revoked],
          current: [...change.current],
        });
      } catch (error) {
        console.error(
          `[dapp-permissions] Listener failed: ${describeError(error)}`,
        );
      }
    }
  }

  private assertOpen(): void {
    if (this.disposed) {
      fail("storage-unavailable", "the permission manager is closed");
    }
  }
}
