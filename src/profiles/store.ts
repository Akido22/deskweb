/**
 * Local profiles (users) for DeskWeb.
 *
 * A profile owns its VFS database, settings, window layout, shell state and
 * application storage. The default profile keeps the pre-0.12 storage keys and
 * IndexedDB database name, so existing data automatically belongs to it after
 * the migration record is written. Other profiles namespace every key under
 * `deskweb.profile.<id>.` and use a separate IndexedDB database.
 */

export const PROFILES_STORAGE_KEY = "deskweb.profiles.v1";
export const ACTIVE_PROFILE_STORAGE_KEY = "deskweb.profile.active.v1";
export const PROFILES_SCHEMA_VERSION = 1;
export const DEFAULT_PROFILE_ID = "default";
export const DEFAULT_PROFILE_NAME = "Default";
export const MAX_PROFILE_NAME_LENGTH = 32;
/** IndexedDB database for installed .dapp packages and their storage. */
export const DAPP_DB_NAME = "deskweb-dapps";

/** Dispatched on `window` with `{ id }` after the user requests a switch. */
export const PROFILE_SWITCH_EVENT = "deskweb:profile-switch";

export interface Profile {
  id: string;
  name: string;
  createdAt: number;
}

interface ProfilesRecord {
  version: typeof PROFILES_SCHEMA_VERSION;
  profiles: Profile[];
}

let memoryActiveProfile: string = DEFAULT_PROFILE_ID;
let memoryProfiles: Profile[] = [];
let profileSequence = 0;

function defaultProfile(): Profile {
  return {
    id: DEFAULT_PROFILE_ID,
    name: DEFAULT_PROFILE_NAME,
    createdAt: 0,
  };
}

function resolveStorage(storage?: Storage): Storage | null {
  if (storage) {
    return storage;
  }
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Trim and bound a profile name; an empty name falls back to "Profile". */
export function normalizeProfileName(value: unknown): string {
  if (typeof value !== "string") {
    return "Profile";
  }
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (trimmed.length === 0) {
    return "Profile";
  }
  return trimmed.slice(0, MAX_PROFILE_NAME_LENGTH);
}

function slugifyProfileName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return slug.length > 0 ? slug : "profile";
}

function normalizeProfiles(value: unknown): Profile[] {
  if (!isRecord(value) || !Array.isArray(value["profiles"])) {
    return [defaultProfile()];
  }
  const profiles: Profile[] = [];
  const seen = new Set<string>();
  for (const entry of value["profiles"]) {
    if (!isRecord(entry)) {
      continue;
    }
    const id = entry["id"];
    if (
      typeof id !== "string" ||
      !/^[a-z0-9][a-z0-9-]*$/.test(id) ||
      seen.has(id)
    ) {
      continue;
    }
    seen.add(id);
    profiles.push({
      id,
      name: normalizeProfileName(entry["name"]),
      createdAt:
        typeof entry["createdAt"] === "number" &&
        Number.isFinite(entry["createdAt"])
          ? entry["createdAt"]
          : 0,
    });
  }
  if (!seen.has(DEFAULT_PROFILE_ID)) {
    profiles.unshift(defaultProfile());
  }
  return profiles;
}

function readRecord(storage?: Storage): ProfilesRecord {
  const store = resolveStorage(storage);
  if (!store) {
    return {
      version: PROFILES_SCHEMA_VERSION,
      profiles:
        memoryProfiles.length > 0 ? [...memoryProfiles] : [defaultProfile()],
    };
  }
  let raw: string | null;
  try {
    raw = store.getItem(PROFILES_STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw === null) {
    const migrated: ProfilesRecord = {
      version: PROFILES_SCHEMA_VERSION,
      profiles: [defaultProfile()],
    };
    // The migration record makes the legacy (pre-profile) data explicitly
    // belong to the default profile.
    try {
      store.setItem(PROFILES_STORAGE_KEY, JSON.stringify(migrated));
    } catch {
      // Storage unavailable: keep working with the in-memory registry.
    }
    return migrated;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return {
      version: PROFILES_SCHEMA_VERSION,
      profiles: normalizeProfiles(parsed),
    };
  } catch {
    return { version: PROFILES_SCHEMA_VERSION, profiles: [defaultProfile()] };
  }
}

function writeRecord(record: ProfilesRecord, storage?: Storage): void {
  memoryProfiles = [...record.profiles];
  const store = resolveStorage(storage);
  if (!store) {
    return;
  }
  try {
    store.setItem(PROFILES_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Quota / private mode: profiles remain available for this session.
  }
}

/** All known profiles, always including the default profile. */
export function loadProfiles(storage?: Storage): Profile[] {
  return readRecord(storage).profiles.map((profile) => ({ ...profile }));
}

/** Id of the profile that owns the current session. */
export function getActiveProfileId(storage?: Storage): string {
  const store = resolveStorage(storage);
  if (!store) {
    return memoryActiveProfile;
  }
  let raw: string | null;
  try {
    raw = store.getItem(ACTIVE_PROFILE_STORAGE_KEY);
  } catch {
    return DEFAULT_PROFILE_ID;
  }
  if (raw === null || !loadProfiles(storage).some((p) => p.id === raw)) {
    return DEFAULT_PROFILE_ID;
  }
  return raw;
}

/** Make an existing profile current. Returns false for unknown ids. */
export function setActiveProfileId(id: string, storage?: Storage): boolean {
  if (!loadProfiles(storage).some((profile) => profile.id === id)) {
    return false;
  }
  memoryActiveProfile = id;
  const store = resolveStorage(storage);
  if (!store) {
    return true;
  }
  try {
    store.setItem(ACTIVE_PROFILE_STORAGE_KEY, id);
  } catch {
    // The switch still applies for this session.
  }
  return true;
}

/** True when the id refers to the profile that owns legacy storage. */
export function isDefaultProfile(id: string = getActiveProfileId()): boolean {
  return id === DEFAULT_PROFILE_ID;
}

/**
 * Namespace a storage key for a profile. The default profile keeps the
 * historical key untouched; every other profile is prefixed.
 */
export function profileKey(
  key: string,
  profileId: string = getActiveProfileId(),
): string {
  if (profileId === DEFAULT_PROFILE_ID) {
    return key;
  }
  return `deskweb.profile.${profileId}.${key}`;
}

/** IndexedDB database name used by the VFS of a profile. */
export function profileVfsDbName(
  profileId: string = getActiveProfileId(),
): string {
  return profileId === DEFAULT_PROFILE_ID
    ? "deskweb"
    : `deskweb-profile-${profileId}`;
}

/** IndexedDB database name used by installed .dapp applications. */
export function profileDappDbName(
  profileId: string = getActiveProfileId(),
): string {
  return profileId === DEFAULT_PROFILE_ID
    ? DAPP_DB_NAME
    : `deskweb-dapps-profile-${profileId}`;
}

/** IndexedDB database name used by mounted host folders of a profile. */
export function profileHostDbName(
  profileId: string = getActiveProfileId(),
): string {
  return `${profileVfsDbName(profileId)}-host`;
}

/** Prefix under which every key of a profile lives (empty for default). */
export function profileKeyPrefix(
  profileId: string = getActiveProfileId(),
): string {
  return profileId === DEFAULT_PROFILE_ID
    ? ""
    : `deskweb.profile.${profileId}.`;
}

/** Create a new profile; it becomes available but not active. */
export function createProfile(rawName: string, storage?: Storage): Profile {
  const name = normalizeProfileName(rawName);
  const record = readRecord(storage);
  const base = `p-${slugifyProfileName(name)}`;
  let id = base;
  let suffix = 2;
  while (record.profiles.some((profile) => profile.id === id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  profileSequence += 1;
  const profile: Profile = {
    id,
    name,
    createdAt: Date.now() + profileSequence,
  };
  record.profiles.push(profile);
  writeRecord(record, storage);
  return { ...profile };
}

/** Rename an existing profile. */
export function renameProfile(
  id: string,
  rawName: string,
  storage?: Storage,
): boolean {
  const record = readRecord(storage);
  const profile = record.profiles.find((entry) => entry.id === id);
  if (!profile) {
    return false;
  }
  profile.name = normalizeProfileName(rawName);
  writeRecord(record, storage);
  return true;
}

/**
 * Delete a profile and its private data. The default profile cannot be
 * deleted. Deleting the active profile switches back to the default one.
 */
export function deleteProfile(id: string, storage?: Storage): boolean {
  if (id === DEFAULT_PROFILE_ID) {
    return false;
  }
  const record = readRecord(storage);
  const next = record.profiles.filter((profile) => profile.id !== id);
  if (next.length === record.profiles.length) {
    return false;
  }
  record.profiles = next;
  writeRecord(record, storage);
  if (getActiveProfileId(storage) === id) {
    setActiveProfileId(DEFAULT_PROFILE_ID, storage);
  }
  removeProfileData(id, storage);
  return true;
}

/**
 * Remove the local data of a profile: its scoped localStorage keys and its
 * own IndexedDB database. Best effort; missing APIs are ignored.
 */
export function removeProfileData(id: string, storage?: Storage): void {
  if (id === DEFAULT_PROFILE_ID) {
    return;
  }
  const store = resolveStorage(storage);
  if (store) {
    const prefix = profileKeyPrefixFromId(id);
    try {
      const keys: string[] = [];
      for (let index = 0; index < store.length; index += 1) {
        const key = store.key(index);
        if (key !== null && key.startsWith(prefix)) {
          keys.push(key);
        }
      }
      for (const key of keys) {
        store.removeItem(key);
      }
    } catch {
      // Storage unavailable: nothing to remove.
    }
  }
  const indexedDb =
    typeof globalThis !== "undefined"
      ? (globalThis as { indexedDB?: IDBFactory }).indexedDB
      : undefined;
  try {
    indexedDb?.deleteDatabase(profileVfsDbNameFromId(id));
  } catch {
    // Best effort cleanup only.
  }
  try {
    indexedDb?.deleteDatabase(`deskweb-dapps-profile-${id}`);
  } catch {
    // Best effort cleanup only.
  }
  try {
    indexedDb?.deleteDatabase(`deskweb-profile-${id}-host`);
  } catch {
    // Best effort cleanup only.
  }
}

function profileKeyPrefixFromId(id: string): string {
  return `deskweb.profile.${id}.`;
}

function profileVfsDbNameFromId(id: string): string {
  return `deskweb-profile-${id}`;
}
