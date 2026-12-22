/**
 * Persisted DeskWeb settings: appearance and start-up behaviour.
 *
 * All values are validated on read so that a damaged localStorage entry can
 * never break the desktop. Defaults reproduce the stock DeskWeb 0.9.1 «Beige»
 * look and the classic DOS start-up.
 */

export type ThemeName = "beige" | "classic";
export type StartMode = "dos" | "gui";
export type Language = "en" | "ru";

export interface DeskwebSettings {
  theme: ThemeName;
  /** "auto" follows the theme, otherwise a "#rrggbb" desktop colour. */
  wallpaper: string;
  /** Accent colour used by active titlebars, selections and menus. */
  accent: string;
  startMode: StartMode;
  clock24: boolean;
  /** Interface language. English is the default so stock behaviour is stable. */
  language: Language;
}

export const SETTINGS_STORAGE_KEY = "deskweb.settings.v1";

/** Dispatched on `window` after any setting changed and was applied. */
export const SETTINGS_CHANGED_EVENT = "deskweb:settings-changed";
/** Ask the host page to reload (used after a VFS reset). */
export const RELOAD_REQUEST_EVENT = "deskweb:reload-request";
/** Ask the host page to clear the WM layout and reload. */
export const WM_RESET_LAYOUT_EVENT = "deskweb:wm-reset-layout";

export const DEFAULT_SETTINGS: DeskwebSettings = {
  theme: "beige",
  wallpaper: "auto",
  accent: "#000080",
  startMode: "dos",
  clock24: true,
  language: "en",
};

export interface ThemeDefinition {
  id: ThemeName;
  label: string;
  desktop: string;
  variables: Readonly<Record<string, string>>;
}

/** Theme palettes are applied as inline custom properties on <html>. */
export const THEMES: Readonly<Record<ThemeName, ThemeDefinition>> = {
  beige: {
    id: "beige",
    label: "Beige",
    desktop: "#c3b091",
    variables: {
      "--deskweb-beige": "#c3b091",
      "--color-desktop-bg": "#c3b091",
      "--color-taskbar-bg": "#c0c0c0",
      "--color-taskbar-border": "#808080",
      "--color-window-border": "#000000",
      "--color-window-shadow": "#808080",
      "--color-window-bg": "#c0c0c0",
      "--color-window-content-bg": "#ffffff",
      "--color-window-active-fg": "#ffffff",
      "--color-window-inactive-bg": "#c3b091",
      "--color-window-inactive-fg": "#000000",
      "--color-button-bg": "#c0c0c0",
      "--color-button-hover": "#e0e0e0",
    },
  },
  classic: {
    id: "classic",
    label: "Classic Gray",
    desktop: "#808080",
    variables: {
      "--deskweb-beige": "#c0c0c0",
      "--color-desktop-bg": "#808080",
      "--color-taskbar-bg": "#c0c0c0",
      "--color-taskbar-border": "#808080",
      "--color-window-border": "#000000",
      "--color-window-shadow": "#808080",
      "--color-window-bg": "#c0c0c0",
      "--color-window-content-bg": "#ffffff",
      "--color-window-active-fg": "#ffffff",
      "--color-window-inactive-bg": "#c0c0c0",
      "--color-window-inactive-fg": "#000000",
      "--color-button-bg": "#c0c0c0",
      "--color-button-hover": "#e0e0e0",
    },
  },
};

export const THEME_ORDER: readonly ThemeName[] = ["beige", "classic"];

export interface ColorPreset {
  label: string;
  /** "auto" follows the theme; every other preset is a "#rrggbb" colour. */
  color: string;
}

export const WALLPAPER_PRESETS: readonly ColorPreset[] = [
  { label: "Theme", color: "auto" },
  { label: "Beige", color: "#c3b091" },
  { label: "Gray", color: "#808080" },
  { label: "Teal", color: "#008080" },
  { label: "Navy", color: "#000080" },
  { label: "Black", color: "#000000" },
];

export const ACCENT_PRESETS: readonly ColorPreset[] = [
  { label: "Blue", color: "#000080" },
  { label: "Teal", color: "#008080" },
  { label: "Green", color: "#008000" },
  { label: "Red", color: "#ff0000" },
  { label: "Magenta", color: "#800080" },
];

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Normalise "#rgb" / "#rrggbb" input to lowercase "#rrggbb", else fallback. */
export function normalizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  if (HEX_COLOR.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const [r, g, b] = trimmed.slice(1);
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function normalizeWallpaper(value: unknown): string {
  if (typeof value === "string" && value.trim().toLowerCase() === "auto") {
    return "auto";
  }
  return normalizeHexColor(value, DEFAULT_SETTINGS.wallpaper);
}

/** Coerce an untrusted object into a fully valid settings record. */
export function normalizeSettings(value: unknown): DeskwebSettings {
  if (!isRecord(value)) {
    return { ...DEFAULT_SETTINGS };
  }
  const theme: ThemeName =
    value["theme"] === "classic" || value["theme"] === "beige"
      ? value["theme"]
      : DEFAULT_SETTINGS.theme;
  const startMode: StartMode =
    value["startMode"] === "gui" || value["startMode"] === "dos"
      ? value["startMode"]
      : DEFAULT_SETTINGS.startMode;
  const clock24 =
    typeof value["clock24"] === "boolean"
      ? value["clock24"]
      : DEFAULT_SETTINGS.clock24;
  const language: Language =
    value["language"] === "ru" || value["language"] === "en"
      ? value["language"]
      : DEFAULT_SETTINGS.language;

  return {
    theme,
    wallpaper: normalizeWallpaper(value["wallpaper"]),
    accent: normalizeHexColor(value["accent"], DEFAULT_SETTINGS.accent),
    startMode,
    clock24,
    language,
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

/** Read persisted settings. Invalid or missing data yields the defaults. */
export function loadSettings(storage?: Storage): DeskwebSettings {
  const store = resolveStorage(storage);
  if (!store) {
    return { ...DEFAULT_SETTINGS };
  }
  let raw: string | null;
  try {
    raw = store.getItem(SETTINGS_STORAGE_KEY);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (!raw) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    return normalizeSettings(JSON.parse(raw) as unknown);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Persist a normalised settings record. Storage failures are non-fatal. */
export function saveSettings(
  settings: DeskwebSettings,
  storage?: Storage,
): DeskwebSettings {
  const normalized = normalizeSettings(settings);
  const store = resolveStorage(storage);
  if (store) {
    try {
      store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Private mode / quota: keep the in-memory defaults rather than crash.
    }
  }
  return normalized;
}

/** Merge a patch over the stored settings and persist the result. */
export function updateSettings(
  patch: Partial<DeskwebSettings>,
  storage?: Storage,
): DeskwebSettings {
  return saveSettings({ ...loadSettings(storage), ...patch }, storage);
}

/**
 * Apply a settings record to a document as inline CSS custom properties.
 * Theme variables come first, then the accent, then the wallpaper override.
 */
export function applySettings(
  settings: DeskwebSettings,
  doc: Document = document,
): void {
  const normalized = normalizeSettings(settings);
  const theme = THEMES[normalized.theme];
  const root = doc.documentElement;
  for (const [name, value] of Object.entries(theme.variables)) {
    root.style.setProperty(name, value);
  }
  root.style.setProperty("--color-accent", normalized.accent);
  root.style.setProperty("--color-window-active-bg", normalized.accent);
  root.style.setProperty("--color-icon-selected", normalized.accent);
  root.style.setProperty(
    "--color-desktop-bg",
    normalized.wallpaper === "auto" ? theme.desktop : normalized.wallpaper,
  );
  root.dataset["theme"] = normalized.theme;
  root.lang = normalized.language;
}

/** Load and apply settings; called once during application start-up. */
export function applyStoredSettings(
  doc: Document = document,
  storage?: Storage,
): DeskwebSettings {
  const settings = loadSettings(storage);
  applySettings(settings, doc);
  return settings;
}

/**
 * Persist a patch, apply it immediately and notify listeners (taskbar clock,
 * other settings windows) via the document's window.
 */
export function changeSettings(
  patch: Partial<DeskwebSettings>,
  doc: Document = document,
  storage?: Storage,
): DeskwebSettings {
  const next = updateSettings(patch, storage);
  applySettings(next, doc);
  doc.defaultView?.dispatchEvent(
    new CustomEvent<DeskwebSettings>(SETTINGS_CHANGED_EVENT, {
      detail: next,
    }),
  );
  return next;
}

/** True when the next start-up should open the GUI instead of the DOS shell. */
export function shouldStartInGui(storage?: Storage): boolean {
  return loadSettings(storage).startMode === "gui";
}
