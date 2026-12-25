import { openDB } from "idb";
import { getActiveProfileId, profileHostDbName } from "../profiles/store";
import { fail, ok, type Result } from "./types";

export type HostMountMode = "read" | "readwrite";
export type HostPermission = "granted" | "denied" | "prompt";
type PermissionMode = "read" | "readwrite";

export interface HostWritable {
  write(data: Blob | ArrayBuffer | Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort?(): Promise<void>;
}

export interface HostFileHandle {
  readonly kind: "file";
  readonly name: string;
  getFile(): Promise<Blob>;
  createWritable?(): Promise<HostWritable>;
}

export interface HostDirectoryHandle {
  readonly kind: "directory";
  readonly name: string;
  queryPermission?(descriptor?: {
    mode: PermissionMode;
  }): Promise<HostPermission>;
  requestPermission?(descriptor?: {
    mode: PermissionMode;
  }): Promise<HostPermission>;
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<HostFileHandle>;
  getDirectoryHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<HostDirectoryHandle>;
  entries?(): AsyncIterable<[string, HostFileHandle | HostDirectoryHandle]>;
  values?(): AsyncIterable<HostFileHandle | HostDirectoryHandle>;
}

export interface HostFolderMount {
  name: string;
  mode: HostMountMode;
  handle: HostDirectoryHandle;
}

export interface HostEntry {
  name: string;
  kind: "file" | "dir";
}

export interface HostFileData {
  name: string;
  blob: Blob;
}

export type HostFolderSelection =
  | { ok: true; mount: HostFolderMount; permission: HostPermission }
  | {
      ok: false;
      error: "unsupported" | "cancelled" | "denied" | "failed";
      message?: string;
    };

const STORE_NAME = "mounts";
const MOUNT_KEY = "fm";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isNotFound(error: unknown): boolean {
  return isRecord(error) && error["name"] === "NotFoundError";
}

/** True only when the browser exposes the secure-context directory picker. */
export function supportsHostFolders(): boolean {
  try {
    return (
      typeof (globalThis as { showDirectoryPicker?: unknown })
        .showDirectoryPicker === "function"
    );
  } catch {
    return false;
  }
}

export function hostPermissionMode(mode: HostMountMode): PermissionMode {
  return mode === "read" ? "read" : "readwrite";
}

/** Display-only mount path. Filesystem access always uses directory handles. */
export function hostFolderPath(
  rootName: string,
  segments: readonly string[],
): string {
  const safeSegments = segments.filter(
    (part) => part.length > 0 && part !== "." && part !== "..",
  );
  return [rootName, ...safeSegments].join("\\");
}

async function openMountDb(): Promise<Awaited<ReturnType<typeof openDB>>> {
  return openDB(profileHostDbName(getActiveProfileId()), 1, {
    upgrade(database) {
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    },
  });
}

/** Load the last mounted folder for the active profile, if any. */
export async function loadHostFolderMount(): Promise<HostFolderMount | null> {
  try {
    const db = await openMountDb();
    try {
      const value: unknown = await db.get(STORE_NAME, MOUNT_KEY);
      if (
        !isRecord(value) ||
        typeof value["name"] !== "string" ||
        (value["mode"] !== "read" && value["mode"] !== "readwrite") ||
        !isRecord(value["handle"]) ||
        value["handle"]["kind"] !== "directory"
      ) {
        return null;
      }
      return {
        name: value["name"],
        mode: value["mode"],
        handle: value["handle"] as unknown as HostDirectoryHandle,
      };
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

async function saveHostFolderMount(
  mount: HostFolderMount | null,
): Promise<void> {
  const db = await openMountDb();
  try {
    if (mount === null) {
      await db.delete(STORE_NAME, MOUNT_KEY);
    } else {
      await db.put(STORE_NAME, mount, MOUNT_KEY);
    }
  } finally {
    db.close();
  }
}

/** Forget the mounted folder; IndexedDB is best-effort during unmount. */
export async function clearHostFolderMount(): Promise<void> {
  try {
    await saveHostFolderMount(null);
  } catch {
    // A handle left in IndexedDB is harmless and can be replaced next time.
  }
}

/** Query permission; `request` must be called from a user gesture. */
export async function getHostPermission(
  mount: HostFolderMount,
  request = false,
): Promise<HostPermission> {
  const method = request
    ? mount.handle.requestPermission
    : mount.handle.queryPermission;
  if (typeof method !== "function") {
    return "granted";
  }
  try {
    const state = await method.call(mount.handle, {
      mode: hostPermissionMode(mount.mode),
    });
    return state === "granted" || state === "denied" ? state : "prompt";
  } catch {
    return request ? "denied" : "prompt";
  }
}

/** Ask the browser for a real folder and persist its handle for this profile. */
export async function chooseHostFolder(
  mode: HostMountMode,
): Promise<HostFolderSelection> {
  const picker = (
    globalThis as {
      showDirectoryPicker?: (options?: {
        mode?: PermissionMode;
      }) => Promise<unknown>;
    }
  ).showDirectoryPicker;
  if (typeof picker !== "function") {
    return { ok: false, error: "unsupported" };
  }
  let picked: unknown;
  try {
    picked = await picker({ mode: hostPermissionMode(mode) });
  } catch (error) {
    const name = isRecord(error) ? error["name"] : undefined;
    if (name === "AbortError") {
      return { ok: false, error: "cancelled" };
    }
    if (name === "NotAllowedError" || name === "SecurityError") {
      return { ok: false, error: "denied", message: describeError(error) };
    }
    return {
      ok: false,
      error: "failed",
      message: describeError(error),
    };
  }
  if (
    !isRecord(picked) ||
    picked["kind"] !== "directory" ||
    typeof picked["name"] !== "string"
  ) {
    return { ok: false, error: "failed", message: "Invalid directory handle" };
  }
  const mount: HostFolderMount = {
    name: picked["name"],
    mode,
    handle: picked as unknown as HostDirectoryHandle,
  };
  let permission = await getHostPermission(mount);
  if (permission === "prompt") {
    permission = await getHostPermission(mount, true);
  }
  if (permission !== "granted") {
    return { ok: false, error: "denied" };
  }
  try {
    await saveHostFolderMount(mount);
  } catch (error) {
    return {
      ok: false,
      error: "failed",
      message: describeError(error),
    };
  }
  return { ok: true, mount, permission };
}

async function resolveDirectory(
  handle: HostDirectoryHandle,
  segments: readonly string[],
): Promise<HostDirectoryHandle> {
  let directory = handle;
  for (const segment of segments) {
    directory = await directory.getDirectoryHandle(segment);
  }
  return directory;
}

async function childHandles(
  directory: HostDirectoryHandle,
): Promise<Array<HostFileHandle | HostDirectoryHandle>> {
  const handles: Array<HostFileHandle | HostDirectoryHandle> = [];
  if (typeof directory.entries === "function") {
    for await (const [, handle] of directory.entries()) {
      handles.push(handle);
    }
    return handles;
  }
  if (typeof directory.values === "function") {
    for await (const handle of directory.values()) {
      handles.push(handle);
    }
    return handles;
  }
  throw new Error("Directory iteration is not supported by this browser");
}

/** List one directory inside the mounted folder (dirs first, alpha). */
export async function listHostDirectory(
  mount: HostFolderMount,
  segments: readonly string[],
): Promise<Result<HostEntry[]>> {
  try {
    const directory = await resolveDirectory(mount.handle, segments);
    const entries: HostEntry[] = (await childHandles(directory)).map(
      (handle) => ({
        name: handle.name,
        kind: handle.kind === "directory" ? "dir" : "file",
      }),
    );
    entries.sort((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === "dir" ? -1 : 1;
      }
      const left = a.name.toLowerCase();
      const right = b.name.toLowerCase();
      return left < right ? -1 : left > right ? 1 : 0;
    });
    return ok(entries);
  } catch (error) {
    return fail("E_IO", `Could not read host folder: ${describeError(error)}`);
  }
}

export async function readHostFile(
  mount: HostFolderMount,
  segments: readonly string[],
  name: string,
): Promise<Result<HostFileData>> {
  try {
    const directory = await resolveDirectory(mount.handle, segments);
    const handle = await directory.getFileHandle(name);
    return ok({ name: handle.name, blob: await handle.getFile() });
  } catch (error) {
    return fail("E_IO", `Could not read host file: ${describeError(error)}`);
  }
}

/** Write bytes into the real folder; read-only mounts fail before any I/O. */
export async function writeHostFile(
  mount: HostFolderMount,
  segments: readonly string[],
  name: string,
  data: Blob | ArrayBuffer | Uint8Array,
  options: { overwrite?: boolean } = {},
): Promise<Result<void>> {
  if (mount.mode !== "readwrite") {
    return fail("E_READ_ONLY", "The host folder is mounted as read-only");
  }
  try {
    const directory = await resolveDirectory(mount.handle, segments);
    if (!options.overwrite) {
      try {
        await directory.getFileHandle(name);
        return fail("E_ALREADY_EXISTS", `Host file already exists: ${name}`);
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
      }
    }
    const handle = await directory.getFileHandle(name, { create: true });
    if (typeof handle.createWritable !== "function") {
      return fail("E_IO", "Writing host files is not supported");
    }
    const writable = await handle.createWritable();
    try {
      await writable.write(data);
      await writable.close();
    } catch (error) {
      await writable.abort?.().catch(() => undefined);
      throw error;
    }
    return ok(undefined);
  } catch (error) {
    return fail("E_IO", `Could not write host file: ${describeError(error)}`);
  }
}
