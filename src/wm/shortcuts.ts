/**
 * Per-profile desktop shortcuts. Stored next to the other profile keys so
 * switching profiles isolates shortcuts without changing the settings schema.
 */

import { getActiveProfileId, profileKey } from "../profiles/store";

export const DESKTOP_SHORTCUTS_STORAGE_KEY = "deskweb.desktop.shortcuts";
export const DESKTOP_SHORTCUTS_VERSION = 1;
export const MAX_SHORTCUT_LABEL_LENGTH = 64;
export const MAX_SHORTCUT_TARGET_LENGTH = 512;

export type DesktopShortcutKind = "app" | "file";

export interface DesktopShortcut {
  id: string;
  kind: DesktopShortcutKind;
  /** Application id for `app`, VFS path for `file`. */
  target: string;
  label: string;
  column: number;
  row: number;
}

export interface DesktopShortcutInput {
  kind: DesktopShortcutKind;
  target: string;
  label?: string;
}

interface StoredShortcuts {
  version: number;
  shortcuts: DesktopShortcut[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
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

function normalizeLabel(value: unknown, fallback: string): string {
  const raw = typeof value === "string" ? value : "";
  const collapsed = raw.replace(/\s+/g, " ").trim();
  const label = collapsed || fallback;
  return label.slice(0, MAX_SHORTCUT_LABEL_LENGTH).trim() || "Shortcut";
}

/** Default label for a file shortcut: the last path segment. */
export function shortcutFileLabel(path: string): string {
  const trimmed = path.trim().replace(/[\\/]+$/g, "");
  const parts = trimmed.split(/[\\/]/).filter((part) => part.length > 0);
  return normalizeLabel(parts[parts.length - 1] ?? trimmed, "Shortcut");
}

/** Make a label unique among existing shortcuts by appending " (n)". */
export function uniqueShortcutLabel(
  existing: readonly Pick<DesktopShortcut, "label">[],
  desired: string,
): string {
  const base = normalizeLabel(desired, "Shortcut");
  const taken = new Set(
    existing.map((entry) => entry.label.toLocaleLowerCase()),
  );
  if (!taken.has(base.toLocaleLowerCase())) {
    return base;
  }
  for (let suffix = 2; suffix < 1000; suffix += 1) {
    const tail = ` (${suffix})`;
    const candidate =
      base
        .slice(0, Math.max(1, MAX_SHORTCUT_LABEL_LENGTH - tail.length))
        .trim() + tail;
    if (!taken.has(candidate.toLocaleLowerCase())) {
      return candidate;
    }
  }
  return base;
}

function normalizeCoordinate(value: unknown): number {
  return typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 999
    ? value
    : 0;
}

/** Validate untrusted persisted data; malformed entries are dropped. */
export function normalizeDesktopShortcuts(value: unknown): DesktopShortcut[] {
  const rawList = Array.isArray(value)
    ? value
    : isRecord(value) && Array.isArray(value["shortcuts"])
      ? value["shortcuts"]
      : [];
  const shortcuts: DesktopShortcut[] = [];
  const seen = new Set<string>();
  for (const entry of rawList) {
    if (!isRecord(entry)) {
      continue;
    }
    const id = entry["id"];
    const kind = entry["kind"];
    const rawTarget = entry["target"];
    if (
      typeof id !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) ||
      seen.has(id) ||
      (kind !== "app" && kind !== "file") ||
      typeof rawTarget !== "string"
    ) {
      continue;
    }
    const target = rawTarget.trim().slice(0, MAX_SHORTCUT_TARGET_LENGTH);
    if (!target) {
      continue;
    }
    seen.add(id);
    shortcuts.push({
      id,
      kind,
      target,
      label: normalizeLabel(
        entry["label"],
        kind === "file" ? shortcutFileLabel(target) : target,
      ),
      column: normalizeCoordinate(entry["column"]),
      row: normalizeCoordinate(entry["row"]),
    });
  }
  return shortcuts;
}

/** Read shortcuts of the active profile; broken data yields an empty list. */
export function loadDesktopShortcuts(storage?: Storage): DesktopShortcut[] {
  const store = resolveStorage(storage);
  if (!store) {
    return [];
  }
  let raw: string | null;
  try {
    raw = store.getItem(
      profileKey(DESKTOP_SHORTCUTS_STORAGE_KEY, getActiveProfileId(store)),
    );
  } catch {
    return [];
  }
  if (!raw) {
    return [];
  }
  try {
    return normalizeDesktopShortcuts(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

/** Persist shortcuts for the active profile; storage failures are non-fatal. */
export function saveDesktopShortcuts(
  shortcuts: readonly DesktopShortcut[],
  storage?: Storage,
): DesktopShortcut[] {
  const normalized = normalizeDesktopShortcuts([...shortcuts]);
  const store = resolveStorage(storage);
  if (store) {
    const record: StoredShortcuts = {
      version: DESKTOP_SHORTCUTS_VERSION,
      shortcuts: normalized,
    };
    try {
      store.setItem(
        profileKey(DESKTOP_SHORTCUTS_STORAGE_KEY, getActiveProfileId(store)),
        JSON.stringify(record),
      );
    } catch {
      // Quota/private mode: the in-memory list still works for this session.
    }
  }
  return normalized;
}
