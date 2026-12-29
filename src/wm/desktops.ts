/**
 * Virtual desktops ("workspaces") owned by the window manager.
 *
 * Desktops and their windows are persisted as part of the WM layout. Each
 * window carries the id of its desktop; only windows of the active desktop are
 * visible and listed in the taskbar.
 */

export const DEFAULT_DESKTOP_ID = "desktop-1";
export const DEFAULT_DESKTOP_NAME = "Desktop 1";
export const MAX_DESKTOP_NAME_LENGTH = 40;
/** Emitted on the kernel bus whenever desktops or the active desktop change. */
export const DESKTOPS_CHANGED_EVENT = "wm:desktops-changed";

export interface DesktopRecord {
  id: string;
  name: string;
  /** Own desktop colour ("#rrggbb"); undefined inherits the global wallpaper. */
  wallpaper?: string;
}

export function defaultDesktops(): DesktopRecord[] {
  return [{ id: DEFAULT_DESKTOP_ID, name: DEFAULT_DESKTOP_NAME }];
}

/** Trim and bound a desktop name; empty names fall back to the given default. */
export function normalizeDesktopName(
  value: unknown,
  fallback = DEFAULT_DESKTOP_NAME,
): string {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (trimmed.length === 0) {
    return fallback;
  }
  return trimmed.slice(0, MAX_DESKTOP_NAME_LENGTH);
}

/** Normalize a per-desktop colour; invalid values mean "inherit global". */
export function normalizeDesktopWallpaper(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [red, green, blue] = trimmed.slice(1);
    return `#${red}${red}${green}${green}${blue}${blue}`.toLowerCase();
  }
  return undefined;
}

/** Validate untrusted persisted desktops; always returns the default one. */
export function normalizeDesktops(value: unknown): DesktopRecord[] {
  if (!Array.isArray(value)) {
    return defaultDesktops();
  }
  const result: DesktopRecord[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null) {
      continue;
    }
    const raw = entry as {
      id?: unknown;
      name?: unknown;
      wallpaper?: unknown;
    };
    if (
      typeof raw.id !== "string" ||
      !/^desktop-[a-z0-9-]+$/.test(raw.id) ||
      seen.has(raw.id)
    ) {
      continue;
    }
    seen.add(raw.id);
    result.push({
      id: raw.id,
      name: normalizeDesktopName(raw.name, `Desktop ${result.length + 1}`),
      wallpaper: normalizeDesktopWallpaper(raw.wallpaper),
    });
  }
  if (result.length === 0) {
    return defaultDesktops();
  }
  return result;
}

const DESKTOP_ID_PATTERN = /^desktop-(\d+)$/;

/** Next free `desktop-<n>` id, based on the numbers already in use. */
export function nextDesktopId(existing: readonly DesktopRecord[]): string {
  let highest = 0;
  for (const desktop of existing) {
    const match = DESKTOP_ID_PATTERN.exec(desktop.id);
    if (match) {
      highest = Math.max(highest, Number.parseInt(match[1] ?? "0", 10));
    }
  }
  return `desktop-${highest + 1}`;
}

/** Next default name (`Desktop N`) that is not used yet. */
export function nextDesktopName(
  existing: readonly DesktopRecord[],
  template: (index: number) => string = (index) => `Desktop ${index}`,
): string {
  const used = new Set(existing.map((desktop) => desktop.name.toLowerCase()));
  let index = existing.length + 1;
  let name = template(index);
  while (used.has(name.toLowerCase())) {
    index += 1;
    name = template(index);
  }
  return normalizeDesktopName(name);
}
