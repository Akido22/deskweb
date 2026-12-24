/**
 * Versioned, namespaced storage for installed .dapp applications.
 *
 * Records live in the per-profile .dapp database under
 * `deskweb.dapp.<appId>`. Only JSON-compatible values are accepted. Schema
 * migrations run synchronously inside the IndexedDB transaction and either
 * commit all steps or leave the previous version untouched.
 */
import type { IDBPDatabase } from "idb";
import { DAPP_APPS_STORE, DAPP_STORAGE_STORE } from "./db";
import { isValidDappId } from "./manifest";

export const DAPP_STORAGE_VERSION = 1;
export const DAPP_STORAGE_NAMESPACE_PREFIX = "deskweb.dapp.";
export const DAPP_STORAGE_MAX_KEYS = 1024;
const STORAGE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const RESERVED_STORAGE_KEYS = new Set([
  "constructor",
  "prototype",
  "__proto__",
]);

export type DappStorageErrorCode =
  | "invalid-app-id"
  | "invalid-key"
  | "invalid-value"
  | "invalid-version"
  | "limit-exceeded"
  | "not-installed"
  | "corrupt-storage"
  | "downgrade"
  | "no-migration"
  | "migration-failed"
  | "storage-failed";

export class DappStorageError extends Error {
  readonly code: DappStorageErrorCode;

  constructor(
    code: DappStorageErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`[dapp-storage] ${message}`, options);
    this.name = "DappStorageError";
    this.code = code;
  }
}

/** Transform the stored key/value map from `from` to the `to` schema version. */
export interface DappStorageMigration {
  from: number;
  to: number;
  migrate: (values: Readonly<Record<string, unknown>>) => unknown;
}

export interface DappStorage {
  readonly appId: string;
  /** Logical namespace inside the per-profile database. */
  readonly namespace: string;
  get<T>(key: string, fallback: T): Promise<T>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
  /** Remove values but keep the current schema version. */
  clear(): Promise<void>;
  getVersion(): Promise<number>;
  /**
   * Advance the storage schema to `targetVersion` using explicit migration
   * steps. Missing steps, downgrades and failed transforms do not write.
   */
  migrateTo(
    targetVersion: number,
    migrations: readonly DappStorageMigration[],
  ): Promise<number>;
}

interface StoredAppStorage {
  version: number;
  values: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function fail(code: DappStorageErrorCode, message: string): never {
  throw new DappStorageError(code, message);
}

/** Namespace for one installed app (the database itself is per profile). */
export function dappStorageNamespace(appId: string): string {
  if (!isValidDappId(appId)) {
    fail("invalid-app-id", `invalid application id "${appId}"`);
  }
  return `${DAPP_STORAGE_NAMESPACE_PREFIX}${appId}`;
}

function isValidStorageKey(key: unknown): key is string {
  return (
    typeof key === "string" &&
    STORAGE_KEY_PATTERN.test(key) &&
    !RESERVED_STORAGE_KEYS.has(key)
  );
}

function cloneJsonValue(value: unknown, code: DappStorageErrorCode): unknown {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch (error) {
    throw new DappStorageError(
      code,
      "app storage values must be JSON-serializable",
      { cause: error },
    );
  }
  if (serialized === undefined) {
    fail(code, "app storage values must be JSON-serializable");
  }
  try {
    return JSON.parse(serialized) as unknown;
  } catch (error) {
    throw new DappStorageError(
      code,
      "app storage value could not be serialized",
      { cause: error },
    );
  }
}

function normalizeValues(
  input: unknown,
  code: DappStorageErrorCode,
): Record<string, unknown> {
  if (!isPlainRecord(input)) {
    fail(code, "stored values must be an object");
  }
  if (Object.keys(input).length > DAPP_STORAGE_MAX_KEYS) {
    fail(code, "stored values contain too many keys");
  }
  const values: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!isValidStorageKey(key)) {
      fail(code, `invalid storage key "${key}"`);
    }
    values[key] = cloneJsonValue(value, code);
  }
  return values;
}

function readStoredRecord(value: unknown): StoredAppStorage {
  if (value === undefined) {
    return { version: DAPP_STORAGE_VERSION, values: {} };
  }
  if (!isRecord(value)) {
    fail("corrupt-storage", "stored app data is not an object");
  }
  const version = value["version"];
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1
  ) {
    fail("corrupt-storage", "stored app data has an invalid schema version");
  }
  return {
    version,
    values: normalizeValues(value["values"], "corrupt-storage"),
  };
}

function wrapStorageError(error: unknown): DappStorageError {
  if (error instanceof DappStorageError) {
    return error;
  }
  return new DappStorageError(
    "storage-failed",
    `storage operation failed: ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  );
}

function assertStorageKey(key: unknown): asserts key is string {
  if (!isValidStorageKey(key)) {
    fail(
      "invalid-key",
      "storage keys must match [A-Za-z0-9][A-Za-z0-9._-]* and be at most 128 characters",
    );
  }
}

/**
 * Bind a storage client to one already-installed app. The registry owns the
 * database connection and exposes this through `registry.storage(appId)`.
 */
export function createDappStorage(
  db: IDBPDatabase,
  appId: string,
): DappStorage {
  const namespace = dappStorageNamespace(appId);

  const get: DappStorage["get"] = async <T>(
    key: string,
    fallback: T,
  ): Promise<T> => {
    assertStorageKey(key);
    const tx = db.transaction(
      [DAPP_APPS_STORE, DAPP_STORAGE_STORE],
      "readonly",
    );
    try {
      const installed = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (installed === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const raw = await tx.objectStore(DAPP_STORAGE_STORE).get(namespace);
      const record = readStoredRecord(raw);
      const result = Object.prototype.hasOwnProperty.call(record.values, key)
        ? (record.values[key] as T)
        : fallback;
      await tx.done;
      return result;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
  };

  const set: DappStorage["set"] = async <T>(
    key: string,
    value: T,
  ): Promise<void> => {
    assertStorageKey(key);
    const cloned = cloneJsonValue(value, "invalid-value");
    const tx = db.transaction(
      [DAPP_APPS_STORE, DAPP_STORAGE_STORE],
      "readwrite",
    );
    try {
      const installed = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (installed === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const raw = await tx.objectStore(DAPP_STORAGE_STORE).get(namespace);
      const record = readStoredRecord(raw);
      if (
        !Object.prototype.hasOwnProperty.call(record.values, key) &&
        Object.keys(record.values).length >= DAPP_STORAGE_MAX_KEYS
      ) {
        fail(
          "limit-exceeded",
          `app storage cannot contain more than ${DAPP_STORAGE_MAX_KEYS} keys`,
        );
      }
      record.values[key] = cloned;
      await tx.objectStore(DAPP_STORAGE_STORE).put(record, namespace);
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
  };

  const remove: DappStorage["remove"] = async (key: string): Promise<void> => {
    assertStorageKey(key);
    const tx = db.transaction(
      [DAPP_APPS_STORE, DAPP_STORAGE_STORE],
      "readwrite",
    );
    try {
      const installed = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (installed === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const store = tx.objectStore(DAPP_STORAGE_STORE);
      const raw = await store.get(namespace);
      const record = readStoredRecord(raw);
      if (Object.prototype.hasOwnProperty.call(record.values, key)) {
        delete record.values[key];
        await store.put(record, namespace);
      }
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
  };

  const clear: DappStorage["clear"] = async (): Promise<void> => {
    const tx = db.transaction(
      [DAPP_APPS_STORE, DAPP_STORAGE_STORE],
      "readwrite",
    );
    try {
      const installed = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (installed === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const store = tx.objectStore(DAPP_STORAGE_STORE);
      const raw = await store.get(namespace);
      const record = readStoredRecord(raw);
      record.values = {};
      await store.put(record, namespace);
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
  };

  const getVersion: DappStorage["getVersion"] = async (): Promise<number> => {
    const tx = db.transaction(
      [DAPP_APPS_STORE, DAPP_STORAGE_STORE],
      "readonly",
    );
    try {
      const installed = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (installed === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const raw = await tx.objectStore(DAPP_STORAGE_STORE).get(namespace);
      const record = readStoredRecord(raw);
      await tx.done;
      return record.version;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
  };

  const migrateTo: DappStorage["migrateTo"] = async (
    targetVersion: number,
    migrations: readonly DappStorageMigration[],
  ): Promise<number> => {
    if (!Number.isSafeInteger(targetVersion) || targetVersion < 1) {
      fail(
        "invalid-version",
        `target storage version must be a positive integer, got ${String(targetVersion)}`,
      );
    }
    const tx = db.transaction(
      [DAPP_APPS_STORE, DAPP_STORAGE_STORE],
      "readwrite",
    );
    try {
      const installed = await tx.objectStore(DAPP_APPS_STORE).get(appId);
      if (installed === undefined) {
        fail("not-installed", `application "${appId}" is not installed`);
      }
      const store = tx.objectStore(DAPP_STORAGE_STORE);
      const raw = await store.get(namespace);
      const record = readStoredRecord(raw);
      if (record.version > targetVersion) {
        fail(
          "downgrade",
          `cannot migrate storage from version ${record.version} down to ${targetVersion}`,
        );
      }
      let version = record.version;
      let values = record.values;
      while (version < targetVersion) {
        const step = migrations.find((candidate) => candidate.from === version);
        if (!step) {
          fail(
            "no-migration",
            `no storage migration registered from version ${version}`,
          );
        }
        if (
          !Number.isSafeInteger(step.to) ||
          step.to <= version ||
          step.to > targetVersion
        ) {
          fail(
            "migration-failed",
            `migration from version ${version} must advance to a version up to ${targetVersion}`,
          );
        }
        let migrated: unknown;
        try {
          migrated = step.migrate(values);
        } catch (error) {
          throw new DappStorageError(
            "migration-failed",
            `storage migration from version ${version} failed`,
            { cause: error },
          );
        }
        if (!isPlainRecord(migrated)) {
          fail(
            "migration-failed",
            `storage migration from version ${version} must return an object`,
          );
        }
        values = normalizeValues(migrated, "migration-failed");
        version = step.to;
      }
      if (version !== record.version) {
        await store.put({ version, values }, namespace);
      }
      await tx.done;
      return version;
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // The transaction has already completed or aborted.
      }
      void tx.done.catch(() => undefined);
      throw wrapStorageError(error);
    }
  };

  return { appId, namespace, get, set, remove, clear, getVersion, migrateTo };
}
