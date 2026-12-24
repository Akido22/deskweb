/**
 * Per-profile registry of installed .dapp applications.
 *
 * Metadata, package payloads and app storage live together in one IndexedDB
 * database per profile. Install/update/enable/uninstall are single
 * transactions, so a failed write never leaves a half-updated in-memory
 * registry. The registry does not execute package code or grant permissions.
 */
import type { IDBPDatabase } from "idb";
import { getActiveProfileId, profileDappDbName } from "../profiles/store";
import { PINNABLE_APP_IDS } from "../settings/store";
import {
  createDappStorage,
  dappStorageNamespace,
  type DappStorage,
} from "./app-storage";
import {
  DAPP_APPS_STORE,
  DAPP_FILES_STORE,
  DAPP_PERMISSIONS_STORE,
  DAPP_STORAGE_STORE,
  openDappDatabase,
} from "./db";
import {
  DAPP_LIMITS,
  DappPackageError,
  isSafeDappPath,
  isValidDappId,
  parseDappManifest,
  type DappManifest,
} from "./manifest";
import type { DappPackage, DappPackageFormat } from "./package";
import { compareDappVersions } from "./semver";

const encoder = new TextEncoder();
const RESERVED_DAPP_IDS = new Set<string>(PINNABLE_APP_IDS);
const MANIFEST_NAME = "manifest.json";

export type DappRegistryErrorCode =
  | "already-installed"
  | "not-installed"
  | "not-newer"
  | "reserved-id"
  | "invalid-package"
  | "invalid-argument"
  | "corrupt-package"
  | "storage-unavailable"
  | "storage-failed";

export class DappRegistryError extends Error {
  readonly code: DappRegistryErrorCode;

  constructor(
    code: DappRegistryErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`[dapp-registry] ${message}`, options);
    this.name = "DappRegistryError";
    this.code = code;
  }
}

/** Public snapshot of one installed application (never exposes payload data). */
export interface InstalledDapp {
  id: string;
  manifest: DappManifest;
  format: DappPackageFormat;
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
}

export interface DappRegistryOptions {
  /** Profile whose database to open; defaults to the active profile. */
  profileId?: string;
  /** Override the database name (useful for tests); otherwise profile-derived. */
  dbName?: string;
  /** Clock override used for deterministic tests. */
  now?: () => number;
}

export type DappRegistryListener = (apps: readonly InstalledDapp[]) => void;

type StoredFilePair = [path: string, data: Uint8Array];

interface NormalizedDappPackage {
  format: DappPackageFormat;
  manifest: DappManifest;
  files: StoredFilePair[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isUint8Array(value: unknown): value is Uint8Array {
  return (
    value instanceof Uint8Array ||
    (ArrayBuffer.isView(value) &&
      Object.prototype.toString.call(value) === "[object Uint8Array]")
  );
}

function fail(code: DappRegistryErrorCode, message: string): never {
  throw new DappRegistryError(code, message);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wrapStorageError(error: unknown): DappRegistryError {
  if (error instanceof DappRegistryError) {
    return error;
  }
  return new DappRegistryError(
    "storage-failed",
    `registry storage operation failed: ${describeError(error)}`,
    { cause: error },
  );
}

function cloneManifest(manifest: DappManifest): DappManifest {
  const copy: DappManifest = {
    id: manifest.id,
    version: manifest.version,
    icon: manifest.icon,
    permissions: [...manifest.permissions],
    entry: manifest.entry,
  };
  if (manifest.title !== undefined) {
    copy.title = manifest.title;
  }
  return copy;
}

function cloneInstalled(app: InstalledDapp): InstalledDapp {
  return {
    id: app.id,
    manifest: cloneManifest(app.manifest),
    format: app.format,
    enabled: app.enabled,
    installedAt: app.installedAt,
    updatedAt: app.updatedAt,
  };
}

/** Validate a stored metadata record; invalid records are skipped on load. */
function reviveInstalled(value: unknown): InstalledDapp | null {
  if (!isRecord(value) || typeof value["id"] !== "string") {
    return null;
  }
  if (value["format"] !== "json" && value["format"] !== "zip") {
    return null;
  }
  let manifest: DappManifest;
  try {
    manifest = parseDappManifest(value["manifest"]);
  } catch {
    return null;
  }
  if (
    manifest.id !== value["id"] ||
    typeof value["enabled"] !== "boolean" ||
    typeof value["installedAt"] !== "number" ||
    !Number.isFinite(value["installedAt"]) ||
    value["installedAt"] < 0 ||
    typeof value["updatedAt"] !== "number" ||
    !Number.isFinite(value["updatedAt"]) ||
    value["updatedAt"] < 0
  ) {
    return null;
  }
  return {
    id: manifest.id,
    manifest,
    format: value["format"],
    enabled: value["enabled"],
    installedAt: value["installedAt"],
    updatedAt: value["updatedAt"],
  };
}

function validateFiles(pairs: unknown, entry: string): StoredFilePair[] {
  if (!Array.isArray(pairs) || pairs.length > DAPP_LIMITS.payloadFiles) {
    fail("corrupt-package", "stored package files are missing or too numerous");
  }
  const files: StoredFilePair[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2) {
      fail("corrupt-package", "stored package file entry is malformed");
    }
    const [rawPath, rawData] = pair as [unknown, unknown];
    if (
      typeof rawPath !== "string" ||
      !isSafeDappPath(rawPath) ||
      rawPath === MANIFEST_NAME ||
      seen.has(rawPath) ||
      !isUint8Array(rawData) ||
      rawData.byteLength > DAPP_LIMITS.fileBytes
    ) {
      fail("corrupt-package", "stored package file entry is malformed");
    }
    total += rawData.byteLength;
    if (total > DAPP_LIMITS.unpackedBytes) {
      fail("corrupt-package", "stored package exceeds the unpacked size limit");
    }
    seen.add(rawPath);
    files.push([rawPath, rawData.slice()]);
  }
  if (!seen.has(entry)) {
    fail("corrupt-package", `stored package is missing entry "${entry}"`);
  }
  return files;
}

/** Re-validate an already parsed package so registry callers are untrusted too. */
function normalizePackage(input: unknown): NormalizedDappPackage {
  if (!isRecord(input)) {
    fail("invalid-package", "package must be an object");
  }
  let manifest: DappManifest;
  try {
    manifest = parseDappManifest(input["manifest"]);
  } catch (error) {
    if (error instanceof DappPackageError) {
      throw new DappRegistryError(
        "invalid-package",
        `package manifest is invalid: ${error.message}`,
        { cause: error },
      );
    }
    fail("invalid-package", "package manifest is invalid");
  }
  const format = input["format"];
  if (format !== "json" && format !== "zip") {
    fail("invalid-package", 'package format must be "json" or "zip"');
  }
  const rawFiles: unknown = input["files"];
  let rawPairs: unknown[];
  try {
    const entries = (
      rawFiles as { entries?: () => Iterable<[unknown, unknown]> } | null
    )?.entries;
    if (typeof entries !== "function") {
      fail("invalid-package", "package files must be a readable Map");
    }
    rawPairs = Array.from(entries.call(rawFiles));
  } catch (error) {
    if (error instanceof DappRegistryError) {
      throw error;
    }
    throw new DappRegistryError(
      "invalid-package",
      "package files must be a readable Map",
      { cause: error },
    );
  }
  if (rawPairs.length > DAPP_LIMITS.payloadFiles) {
    fail(
      "invalid-package",
      `package contains more than ${DAPP_LIMITS.payloadFiles} files`,
    );
  }
  const manifestSize = encoder.encode(JSON.stringify(manifest)).byteLength;
  if (manifestSize > DAPP_LIMITS.unpackedBytes) {
    fail("invalid-package", "package manifest exceeds the unpacked size limit");
  }
  let total = manifestSize;
  const files: StoredFilePair[] = [];
  const seen = new Set<string>();
  for (const rawPair of rawPairs) {
    if (!Array.isArray(rawPair) || rawPair.length !== 2) {
      fail("invalid-package", "package file entry is malformed");
    }
    const [path, data] = rawPair as [unknown, unknown];
    if (
      typeof path !== "string" ||
      !isSafeDappPath(path) ||
      path === MANIFEST_NAME ||
      seen.has(path) ||
      !isUint8Array(data)
    ) {
      fail("invalid-package", "package contains an invalid file entry");
    }
    if (data.byteLength > DAPP_LIMITS.fileBytes) {
      fail(
        "invalid-package",
        `package file "${path}" exceeds ${DAPP_LIMITS.fileBytes} bytes`,
      );
    }
    total += data.byteLength;
    if (total > DAPP_LIMITS.unpackedBytes) {
      fail(
        "invalid-package",
        `package exceeds ${DAPP_LIMITS.unpackedBytes} unpacked bytes`,
      );
    }
    seen.add(path);
    files.push([path, data.slice()]);
  }
  if (!seen.has(manifest.entry)) {
    fail(
      "invalid-package",
      `package is missing entry file "${manifest.entry}"`,
    );
  }
  return { format, manifest, files };
}

/** A profile-scoped catalog of installed .dapp packages. */
export class DappRegistry {
  private readonly apps = new Map<string, InstalledDapp>();
  private readonly listeners = new Set<DappRegistryListener>();
  private disposed = false;

  private constructor(
    private readonly db: IDBPDatabase,
    readonly profileId: string,
    readonly dbName: string,
    private readonly now: () => number,
  ) {}

  /** Open the active (or explicitly selected) profile's .dapp database. */
  static async create(
    options: DappRegistryOptions = {},
  ): Promise<DappRegistry> {
    const profileId = options.profileId ?? getActiveProfileId();
    const dbName = options.dbName ?? profileDappDbName(profileId);
    let db: IDBPDatabase;
    try {
      db = await openDappDatabase(dbName);
    } catch (error) {
      throw new DappRegistryError(
        "storage-unavailable",
        `could not open the .dapp database: ${describeError(error)}`,
        { cause: error },
      );
    }
    const registry = new DappRegistry(
      db,
      profileId,
      dbName,
      options.now ?? Date.now,
    );
    try {
      const records = (await db.getAll(DAPP_APPS_STORE)) as unknown[];
      for (const raw of records) {
        const installed = reviveInstalled(raw);
        if (installed) {
          registry.apps.set(installed.id, installed);
        } else {
          console.warn(
            `[dapp-registry] Ignoring invalid installed app record in "${dbName}".`,
          );
        }
      }
      return registry;
    } catch (error) {
      db.close();
      throw new DappRegistryError(
        "storage-unavailable",
        `could not read the .dapp database: ${describeError(error)}`,
        { cause: error },
      );
    }
  }

  /** Every installed app, including disabled ones, in install order. */
  list(): InstalledDapp[] {
    return Array.from(this.apps.values(), cloneInstalled).sort(
      (left, right) =>
        left.installedAt - right.installedAt || left.id.localeCompare(right.id),
    );
  }

  get(appId: string): InstalledDapp | undefined {
    const installed = this.apps.get(appId);
    return installed ? cloneInstalled(installed) : undefined;
  }

  isEnabled(appId: string): boolean {
    return this.apps.get(appId)?.enabled === true;
  }

  /** Install a new package. Installing an existing id requires `update`. */
  async install(pkg: DappPackage): Promise<InstalledDapp> {
    this.assertOpen();
    const normalized = normalizePackage(pkg);
    const id = normalized.manifest.id;
    if (RESERVED_DAPP_IDS.has(id)) {
      fail(
        "reserved-id",
        `application id "${id}" is reserved by a built-in app`,
      );
    }
    const timestamp = this.timestamp();
    const record: InstalledDapp = {
      id,
      manifest: normalized.manifest,
      format: normalized.format,
      enabled: true,
      installedAt: timestamp,
      updatedAt: timestamp,
    };
    const tx = this.db.transaction(
      [DAPP_APPS_STORE, DAPP_FILES_STORE, DAPP_STORAGE_STORE],
      "readwrite",
    );
    try {
      const existing = await tx.objectStore(DAPP_APPS_STORE).get(id);
      if (existing !== undefined) {
        fail("already-installed", `application "${id}" is already installed`);
      }
      await tx.objectStore(DAPP_FILES_STORE).put(normalized.files, id);
      await tx.objectStore(DAPP_APPS_STORE).put(record, id);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
    this.apps.set(id, record);
    this.notify();
    return cloneInstalled(record);
  }

  /** Replace an installed package with a strictly newer SemVer version. */
  async update(pkg: DappPackage): Promise<InstalledDapp> {
    this.assertOpen();
    const normalized = normalizePackage(pkg);
    const id = normalized.manifest.id;
    if (RESERVED_DAPP_IDS.has(id)) {
      fail(
        "reserved-id",
        `application id "${id}" is reserved by a built-in app`,
      );
    }
    const tx = this.db.transaction(
      [DAPP_APPS_STORE, DAPP_FILES_STORE],
      "readwrite",
    );
    let updated: InstalledDapp;
    try {
      const rawExisting = await tx.objectStore(DAPP_APPS_STORE).get(id);
      if (rawExisting === undefined) {
        fail("not-installed", `application "${id}" is not installed`);
      }
      const existing = reviveInstalled(rawExisting);
      if (!existing) {
        fail("corrupt-package", `installed app "${id}" has invalid metadata`);
      }
      if (
        compareDappVersions(
          normalized.manifest.version,
          existing.manifest.version,
        ) <= 0
      ) {
        fail(
          "not-newer",
          `version ${normalized.manifest.version} is not newer than installed version ${existing.manifest.version}`,
        );
      }
      updated = {
        id,
        manifest: normalized.manifest,
        format: normalized.format,
        enabled: existing.enabled,
        installedAt: existing.installedAt,
        updatedAt: Math.max(this.timestamp(), existing.installedAt),
      };
      await tx.objectStore(DAPP_FILES_STORE).put(normalized.files, id);
      await tx.objectStore(DAPP_APPS_STORE).put(updated, id);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
    this.apps.set(id, updated);
    this.notify();
    return cloneInstalled(updated);
  }

  /** Enable or disable an installed app while keeping its package and data. */
  async setEnabled(appId: string, enabled: boolean): Promise<InstalledDapp> {
    this.assertOpen();
    if (typeof enabled !== "boolean") {
      fail("invalid-argument", "enabled must be a boolean");
    }
    const tx = this.db.transaction(DAPP_APPS_STORE, "readwrite");
    let updated: InstalledDapp;
    try {
      const rawExisting = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (rawExisting === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const existing = reviveInstalled(rawExisting);
      if (!existing) {
        fail(
          "corrupt-package",
          `installed app "${appId}" has invalid metadata`,
        );
      }
      updated = {
        ...existing,
        enabled,
        updatedAt: Math.max(this.timestamp(), existing.updatedAt),
      };
      await tx.objectStore(DAPP_APPS_STORE).put(updated, appId);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
    this.apps.set(appId, updated);
    this.notify();
    return cloneInstalled(updated);
  }

  enable(appId: string): Promise<InstalledDapp> {
    return this.setEnabled(appId, true);
  }

  disable(appId: string): Promise<InstalledDapp> {
    return this.setEnabled(appId, false);
  }

  /**
   * Remove metadata, package files and app storage in one transaction.
   * Returns false when the id was not installed.
   */
  async uninstall(appId: string): Promise<boolean> {
    this.assertOpen();
    if (!this.apps.has(appId) || !isValidDappId(appId)) {
      return false;
    }
    const namespace = dappStorageNamespace(appId);
    const tx = this.db.transaction(
      [
        DAPP_APPS_STORE,
        DAPP_FILES_STORE,
        DAPP_STORAGE_STORE,
        DAPP_PERMISSIONS_STORE,
      ],
      "readwrite",
    );
    try {
      await tx.objectStore(DAPP_APPS_STORE).delete(appId);
      await tx.objectStore(DAPP_FILES_STORE).delete(appId);
      await tx.objectStore(DAPP_STORAGE_STORE).delete(namespace);
      await tx.objectStore(DAPP_PERMISSIONS_STORE).delete(appId);
      await tx.done;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
    this.apps.delete(appId);
    this.notify();
    return true;
  }

  /** Load the stored package payload, or undefined when the app is absent. */
  async getPackage(appId: string): Promise<DappPackage | undefined> {
    this.assertOpen();
    const installed = this.apps.get(appId);
    if (!installed) {
      return undefined;
    }
    const tx = this.db.transaction(
      [DAPP_APPS_STORE, DAPP_FILES_STORE],
      "readonly",
    );
    try {
      const rawApp = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (rawApp === undefined) {
        await tx.done;
        return undefined;
      }
      const snapshot = reviveInstalled(rawApp);
      if (!snapshot) {
        fail(
          "corrupt-package",
          `installed app "${appId}" has invalid metadata`,
        );
      }
      const rawFiles = await tx.objectStore(DAPP_FILES_STORE).get(appId);
      const pairs = validateFiles(rawFiles, snapshot.manifest.entry);
      const files = new Map<string, Uint8Array>(pairs);
      await tx.done;
      return {
        format: snapshot.format,
        manifest: cloneManifest(snapshot.manifest),
        files,
      };
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
  }

  /**
   * Versioned storage handle for an installed app. The handle stays bound to
   * this profile/database; every operation re-checks that the app is installed.
   */
  storage(appId: string): DappStorage {
    this.assertOpen();
    if (!this.apps.has(appId)) {
      fail("not-installed", `application "${appId}" is not installed`);
    }
    return createDappStorage(this.db, appId);
  }

  /** Subscribe to install/update/enable/disable/uninstall changes. */
  subscribe(listener: DappRegistryListener): () => void {
    this.assertOpen();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Close the database connection. Pending storage handles stop working. */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.listeners.clear();
    this.db.close();
  }

  private assertOpen(): void {
    if (this.disposed) {
      fail("storage-unavailable", "the app registry is closed");
    }
  }

  private timestamp(): number {
    const value = this.now();
    return Number.isFinite(value) && value >= 0
      ? Math.max(0, Math.trunc(value))
      : Date.now();
  }

  private notify(): void {
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(this.list());
      } catch (error) {
        console.error(
          `[dapp-registry] Listener failed: ${describeError(error)}`,
        );
      }
    }
  }
}
