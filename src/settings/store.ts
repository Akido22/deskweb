/**
 * Persisted DeskWeb settings: appearance and start-up behaviour.
 *
 * All values are validated on read so that a damaged localStorage entry can
 * never break the desktop. Defaults reproduce the stock DeskWeb look and the
 * classic DOS start-up.
 */

import { getActiveProfileId, profileKey } from "../profiles/store";

export type ThemeName = "beige" | "classic" | "dark" | "win311";
export type StartMode = "dos" | "gui";
export type Language = "en" | "ru";

/** Schema version written to localStorage and embedded in the record. */
export const SETTINGS_SCHEMA_VERSION = 3;

export interface DeskwebSettings {
  version: typeof SETTINGS_SCHEMA_VERSION;
  theme: ThemeName;
  /** "auto" follows the theme, otherwise a "#rrggbb" desktop colour. */
  wallpaper: string;
  /** Accent colour used by active titlebars, selections and menus. */
  accent: string;
  startMode: StartMode;
  clock24: boolean;
  /** Interface language. English is the default so stock behaviour is stable. */
  language: Language;
  /** Taskbar-pinned application ids, in display order. */
  pinnedApps: string[];
  /** Lower-case extension (without dot) → application id. */
  fileAssociations: Record<string, string>;
  /** Reopen the windows of the previous session after a page reload. */
  restoreSession: boolean;
  /** Play short synthesized UI sounds. Off by default. */
  sounds: boolean;
  /** Disable window/DOM motion regardless of the OS preference. */
  reducedMotion: boolean;
  /** Show icon-only, narrower buttons on the taskbar. */
  compactTaskbar: boolean;
  /** Use the Windows 3.11 Program Manager shell instead of desktop icons/taskbar. */
  programManager: boolean;
  /** Allow shell commands with the network permission (e.g. ping) to use fetch. */
  allowTerminalNetwork: boolean;
}

export const SETTINGS_STORAGE_KEY = "deskweb.settings.v3";
/** Legacy locations, migrated to the current key on first load. */
export const SETTINGS_STORAGE_KEY_V2 = "deskweb.settings.v2";
/** Read-only legacy location, migrated to the current key on first load. */
export const LEGACY_SETTINGS_STORAGE_KEY = "deskweb.settings.v1";
const LEGACY_SETTINGS_STORAGE_KEYS: readonly string[] = [
  SETTINGS_STORAGE_KEY_V2,
  LEGACY_SETTINGS_STORAGE_KEY,
];

/** DeskWeb applications that may be pinned or used as file handlers. */
export const PINNABLE_APP_IDS: readonly string[] = [
  "about",
  "terminal",
  "notepad",
  "calc",
  "fm",
  "paint",
  "media",
  "settings",
  "taskmgr",
  "clock",
  "recycle",
  "search",
];

const knownAppIds = new Set<string>(PINNABLE_APP_IDS);

/**
 * Teach the settings store about applications registered at runtime (the
 * built-ins are known from the start). External app ids are then accepted for
 * pinning and file associations just like built-in ones.
 */
export function registerKnownAppIds(ids: readonly string[]): void {
  for (const id of ids) {
    if (typeof id === "string" && id.trim() !== "") {
      knownAppIds.add(id.trim().toLowerCase());
    }
  }
}

/** True for built-in applications and external apps registered at runtime. */
export function isKnownAppId(value: unknown): value is string {
  return typeof value === "string" && knownAppIds.has(value);
}

/** Associations used when a file has no valid user-defined handler. */
export const DEFAULT_FILE_ASSOCIATIONS: Readonly<Record<string, string>> = {
  txt: "notepad",
  md: "notepad",
  markdown: "notepad",
  png: "paint",
  jpg: "paint",
  jpeg: "paint",
  webp: "media",
  gif: "media",
  mp3: "media",
  wav: "media",
  ogg: "media",
  mp4: "media",
  webm: "media",
  ogv: "media",
};

/** Dispatched on `window` after any setting changed and was applied. */
export const SETTINGS_CHANGED_EVENT = "deskweb:settings-changed";
/** Ask the host page to reload (used after a VFS reset). */
export const RELOAD_REQUEST_EVENT = "deskweb:reload-request";
/** Ask the host page to clear the WM layout and reload. */
export const WM_RESET_LAYOUT_EVENT = "deskweb:wm-reset-layout";

export const DEFAULT_SETTINGS: DeskwebSettings = {
  version: SETTINGS_SCHEMA_VERSION,
  theme: "beige",
  wallpaper: "auto",
  accent: "#000080",
  startMode: "dos",
  clock24: true,
  language: "en",
  pinnedApps: [],
  fileAssociations: { ...DEFAULT_FILE_ASSOCIATIONS },
  restoreSession: true,
  sounds: false,
  reducedMotion: false,
  compactTaskbar: false,
  programManager: false,
  allowTerminalNetwork: false,
};

export interface ThemeDefinition {
  id: ThemeName;
  label: string;
  desktop: string;
  variables: Readonly<Record<string, string>>;
}

/**
 * Neutral semantic tokens shared by the light themes. They keep Beige and
 * Classic Gray compatible with the pre-1.3 look while giving every surface a
 * named role that the dark palette can override.
 */
const LIGHT_THEME_VARIABLES: Readonly<Record<string, string>> = {
  "--color-text": "#000000",
  "--color-text-muted": "#404040",
  "--color-disabled": "#808080",
  "--color-on-accent": "#ffffff",
  "--color-field-bg": "#ffffff",
  "--color-app-bg": "#c0c0c0",
  "--color-border": "#808080",
  "--color-border-subtle": "#c0c0c0",
  "--color-window-border": "#000000",
  "--color-window-shadow": "#808080",
  "--color-window-bg": "#c0c0c0",
  "--color-window-content-bg": "#ffffff",
  "--color-window-active-fg": "#ffffff",
  "--color-window-inactive-fg": "#000000",
  "--color-button-bg": "#c0c0c0",
  "--color-button-hover": "#e0e0e0",
  "--color-danger": "#800000",
  "--color-link": "var(--color-accent)",
  "--color-focus-ring": "var(--color-accent)",
  "--color-code-bg": "#f0f0f0",
  "--color-panel-alt": "#d6d6d6",
  "--color-tab-bg": "#b0b0b0",
  "--color-terminal-bg": "#000000",
  "--color-terminal-fg": "#00aa00",
  "--color-overlay-bg": "#808080",
  "--color-work-area-bg": "#808080",
  "--color-warning-bg": "#fff7d6",
  "--color-snap-bg": "rgba(0, 0, 0, 0.12)",
};

/** Windows 3.11 16-colour palette, exposed as `--win311-<name>` tokens. */
export const WIN311_PALETTE = {
  black: "#000000",
  blue: "#000080",
  green: "#008000",
  cyan: "#008080",
  red: "#800000",
  magenta: "#800080",
  brown: "#808000",
  lightgray: "#c0c0c0",
  darkgray: "#808080",
  lightblue: "#0000ff",
  lightgreen: "#00ff00",
  lightcyan: "#00ffff",
  lightred: "#ff0000",
  lightmagenta: "#ff00ff",
  yellow: "#ffff00",
  white: "#ffffff",
} as const;

const WIN311_PALETTE_VARIABLES: Readonly<Record<string, string>> =
  Object.fromEntries(
    Object.entries(WIN311_PALETTE).map(([name, color]) => [
      `--win311-${name}`,
      color,
    ]),
  );

/** Tokenised 3D bevels shared by the Windows 3.11 chrome. */
const WIN311_BEVEL_VARIABLES: Readonly<Record<string, string>> = {
  "--win311-bevel-raised":
    "inset 1px 1px 0 var(--win311-white), inset -1px -1px 0 var(--win311-black), inset 2px 2px 0 var(--win311-lightgray), inset -2px -2px 0 var(--win311-darkgray)",
  "--win311-bevel-sunken":
    "inset 1px 1px 0 var(--win311-darkgray), inset -1px -1px 0 var(--win311-white), inset 2px 2px 0 var(--win311-black), inset -2px -2px 0 var(--win311-lightgray)",
  "--win311-bevel-window":
    "inset 1px 1px 0 var(--win311-lightgray), inset -1px -1px 0 var(--win311-darkgray)",
  "--win311-bevel-field":
    "inset 1px 1px 0 var(--win311-darkgray), inset -1px -1px 0 var(--win311-white)",
};

/** Local system font stack for the Windows 3.11 skin (no web fonts). */
export const WIN311_FONT =
  '"MS Sans Serif", "Microsoft Sans Serif", Tahoma, "Segoe UI", system-ui, sans-serif';

/** Theme palettes are applied as inline custom properties on <html>. */
export const THEMES: Readonly<Record<ThemeName, ThemeDefinition>> = {
  beige: {
    id: "beige",
    label: "Beige",
    desktop: "#c3b091",
    variables: {
      ...LIGHT_THEME_VARIABLES,
      "--deskweb-beige": "#c3b091",
      "--color-desktop-bg": "#c3b091",
      "--color-taskbar-bg": "#c0c0c0",
      "--color-taskbar-border": "#808080",
      "--color-window-inactive-bg": "#c3b091",
    },
  },
  classic: {
    id: "classic",
    label: "Classic Gray",
    desktop: "#808080",
    variables: {
      ...LIGHT_THEME_VARIABLES,
      "--deskweb-beige": "#c0c0c0",
      "--color-desktop-bg": "#808080",
      "--color-taskbar-bg": "#c0c0c0",
      "--color-taskbar-border": "#808080",
      "--color-window-inactive-bg": "#c0c0c0",
    },
  },
  dark: {
    id: "dark",
    label: "Dark",
    desktop: "#15161a",
    variables: {
      "--deskweb-beige": "#3d3e48",
      "--color-desktop-bg": "#15161a",
      "--color-taskbar-bg": "#212227",
      "--color-taskbar-border": "#4a4b55",
      "--color-window-border": "#000000",
      "--color-window-shadow": "#000000",
      "--color-window-bg": "#2a2b31",
      "--color-window-content-bg": "#1c1d21",
      "--color-window-active-fg": "#ffffff",
      "--color-window-inactive-bg": "#3d3e48",
      "--color-window-inactive-fg": "#e8e4db",
      "--color-button-bg": "#34353c",
      "--color-button-hover": "#45464f",
      "--color-text": "#ece8df",
      "--color-text-muted": "#aca89f",
      "--color-disabled": "#85858d",
      "--color-on-accent": "#ffffff",
      "--color-field-bg": "#191a1e",
      "--color-app-bg": "#2f3036",
      "--color-border": "#5b5c65",
      "--color-border-subtle": "#46474f",
      "--color-danger": "#ff9388",
      "--color-link": "#93b7ff",
      "--color-focus-ring": "#ffd166",
      "--color-code-bg": "#26272c",
      "--color-panel-alt": "#35363d",
      "--color-tab-bg": "#3a3b42",
      "--color-terminal-bg": "#000000",
      "--color-terminal-fg": "#00aa00",
      "--color-overlay-bg": "rgba(0, 0, 0, 0.62)",
      "--color-work-area-bg": "#101115",
      "--color-warning-bg": "#3f3720",
      "--color-snap-bg": "rgba(255, 255, 255, 0.14)",
    },
  },
  win311: {
    id: "win311",
    label: "Windows 3.11",
    desktop: "#008080",
    variables: {
      ...LIGHT_THEME_VARIABLES,
      ...WIN311_PALETTE_VARIABLES,
      ...WIN311_BEVEL_VARIABLES,
      "--win311-titlebar-active-bg": "var(--color-window-active-bg)",
      "--win311-titlebar-active-fg": "#ffffff",
      "--win311-titlebar-inactive-bg": "#808080",
      "--win311-titlebar-inactive-fg": "#c0c0c0",
      "--win311-desktop-bg": "#008080",
      "--win311-desktop-fg": "#ffffff",
      "--win311-font": WIN311_FONT,
      "--win311-font-size": "12px",
      "--font-ui": "var(--win311-font)",
      "--deskweb-beige": "#c0c0c0",
      "--color-desktop-bg": "#008080",
      "--color-taskbar-bg": "#c0c0c0",
      "--color-taskbar-border": "#000000",
      "--color-window-border": "#000000",
      "--color-window-shadow": "#000000",
      "--color-window-bg": "#c0c0c0",
      "--color-window-content-bg": "#ffffff",
      "--color-window-active-fg": "#ffffff",
      "--color-window-inactive-bg": "#808080",
      "--color-window-inactive-fg": "#c0c0c0",
      "--color-button-bg": "#c0c0c0",
      "--color-button-hover": "#dfdfdf",
      "--color-text": "#000000",
      "--color-text-muted": "#404040",
      "--color-disabled": "#808080",
      "--color-field-bg": "#ffffff",
      "--color-app-bg": "#c0c0c0",
      "--color-border": "#808080",
      "--color-border-subtle": "#c0c0c0",
      "--color-danger": "#800000",
      "--color-link": "#000080",
      "--color-focus-ring": "#000000",
      "--color-code-bg": "#ffffff",
      "--color-panel-alt": "#dfdfdf",
      "--color-tab-bg": "#c0c0c0",
      "--color-overlay-bg": "rgba(0, 0, 0, 0.35)",
      "--color-work-area-bg": "#008080",
      "--color-warning-bg": "#ffff00",
      "--color-snap-bg": "rgba(255, 255, 255, 0.25)",
    },
  },
};

export const THEME_ORDER: readonly ThemeName[] = [
  "beige",
  "classic",
  "dark",
  "win311",
];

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

/** True for the built-in theme ids (unknown values fall back to Beige). */
export function isThemeName(value: unknown): value is ThemeName {
  return (
    value === "beige" ||
    value === "classic" ||
    value === "dark" ||
    value === "win311"
  );
}

function normalizeWallpaper(value: unknown): string {
  if (typeof value === "string" && value.trim().toLowerCase() === "auto") {
    return "auto";
  }
  return normalizeHexColor(value, DEFAULT_SETTINGS.wallpaper);
}

/** Normalise an extension (with or without a leading dot), else return "". */
export function normalizeExtension(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const extension = value.trim().replace(/^\.+/, "").toLowerCase();
  return /^[a-z0-9][a-z0-9+_-]*$/.test(extension) ? extension : "";
}

/** Return the lower-case extension of a path/name, or "" when it has none. */
export function fileExtension(path: string): string {
  const name = path.slice(
    Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1,
  );
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) {
    return "";
  }
  return normalizeExtension(name.slice(dot + 1));
}

function normalizePinnedApps(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const pinned: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") {
      continue;
    }
    const id = entry.trim().toLowerCase();
    if (isKnownAppId(id) && !seen.has(id)) {
      seen.add(id);
      pinned.push(id);
    }
  }
  return pinned;
}

function normalizeFileAssociations(value: unknown): Record<string, string> {
  const result: Record<string, string> = { ...DEFAULT_FILE_ASSOCIATIONS };
  if (!isRecord(value)) {
    return result;
  }
  for (const [rawExtension, rawAppId] of Object.entries(value)) {
    const extension = normalizeExtension(rawExtension);
    if (!extension || typeof rawAppId !== "string") {
      continue;
    }
    const appId = rawAppId.trim().toLowerCase();
    if (isKnownAppId(appId)) {
      result[extension] = appId;
    }
  }
  return result;
}

/** Return a fresh copy of the defaults (no shared arrays/objects). */
function cloneDefaults(): DeskwebSettings {
  return {
    ...DEFAULT_SETTINGS,
    pinnedApps: [...DEFAULT_SETTINGS.pinnedApps],
    fileAssociations: { ...DEFAULT_SETTINGS.fileAssociations },
    restoreSession: DEFAULT_SETTINGS.restoreSession,
  };
}

/** Coerce an untrusted object into a fully valid settings record. */
export function normalizeSettings(value: unknown): DeskwebSettings {
  if (!isRecord(value)) {
    return cloneDefaults();
  }
  const theme: ThemeName = isThemeName(value["theme"])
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
  const restoreSession =
    typeof value["restoreSession"] === "boolean"
      ? value["restoreSession"]
      : DEFAULT_SETTINGS.restoreSession;
  const sounds =
    typeof value["sounds"] === "boolean"
      ? value["sounds"]
      : DEFAULT_SETTINGS.sounds;
  const reducedMotion =
    typeof value["reducedMotion"] === "boolean"
      ? value["reducedMotion"]
      : DEFAULT_SETTINGS.reducedMotion;
  const compactTaskbar =
    typeof value["compactTaskbar"] === "boolean"
      ? value["compactTaskbar"]
      : DEFAULT_SETTINGS.compactTaskbar;
  const programManager =
    typeof value["programManager"] === "boolean"
      ? value["programManager"]
      : DEFAULT_SETTINGS.programManager;
  const allowTerminalNetwork =
    typeof value["allowTerminalNetwork"] === "boolean"
      ? value["allowTerminalNetwork"]
      : DEFAULT_SETTINGS.allowTerminalNetwork;

  return {
    version: SETTINGS_SCHEMA_VERSION,
    theme,
    wallpaper: normalizeWallpaper(value["wallpaper"]),
    accent: normalizeHexColor(value["accent"], DEFAULT_SETTINGS.accent),
    startMode,
    clock24,
    language,
    pinnedApps: normalizePinnedApps(value["pinnedApps"]),
    fileAssociations: normalizeFileAssociations(value["fileAssociations"]),
    restoreSession,
    sounds,
    reducedMotion,
    compactTaskbar,
    programManager,
    allowTerminalNetwork,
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

function readStoredValue(
  store: Storage,
  key: string,
): { found: boolean; value: unknown } {
  let raw: string | null;
  try {
    raw = store.getItem(key);
  } catch {
    return { found: false, value: undefined };
  }
  if (!raw) {
    return { found: false, value: undefined };
  }
  try {
    return { found: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { found: false, value: undefined };
  }
}

/**
 * Read persisted settings. The current key wins; when it is absent the legacy
 * v1 record is migrated and written back as v2. Invalid or missing data yields
 * the defaults.
 */
export function loadSettings(storage?: Storage): DeskwebSettings {
  const store = resolveStorage(storage);
  if (!store) {
    return cloneDefaults();
  }
  const profileId = getActiveProfileId(store);
  const current = readStoredValue(
    store,
    profileKey(SETTINGS_STORAGE_KEY, profileId),
  );
  if (current.found) {
    return normalizeSettings(current.value);
  }
  for (const legacyKey of LEGACY_SETTINGS_STORAGE_KEYS) {
    const legacy = readStoredValue(store, profileKey(legacyKey, profileId));
    if (!legacy.found) {
      continue;
    }
    const migrated = normalizeSettings(legacy.value);
    try {
      store.setItem(
        profileKey(SETTINGS_STORAGE_KEY, profileId),
        JSON.stringify(migrated),
      );
    } catch {
      // Keep working from the migrated in-memory record when storage is full.
    }
    return migrated;
  }
  return cloneDefaults();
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
      store.setItem(
        profileKey(SETTINGS_STORAGE_KEY, getActiveProfileId(store)),
        JSON.stringify(normalized),
      );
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
  const desktopBackground =
    normalized.wallpaper === "auto" ? theme.desktop : normalized.wallpaper;
  const root = doc.documentElement;
  // A skin can add tokens the other themes do not use (for example the
  // Windows 3.11 bevels, palette and UI font). Clear every theme token first
  // so switching back never leaves the previous skin behind.
  for (const themeDefinition of Object.values(THEMES)) {
    for (const name of Object.keys(themeDefinition.variables)) {
      root.style.removeProperty(name);
    }
  }
  for (const [name, value] of Object.entries(theme.variables)) {
    root.style.setProperty(name, value);
  }
  root.style.setProperty("--color-accent", normalized.accent);
  root.style.setProperty("--color-window-active-bg", normalized.accent);
  root.style.setProperty("--color-icon-selected", normalized.accent);
  root.style.setProperty("--color-desktop-bg", desktopBackground);
  root.dataset["theme"] = normalized.theme;
  root.dataset["reducedMotion"] = normalized.reducedMotion ? "true" : "false";
  root.lang = normalized.language;
  // Keep the browser/PWA chrome (address bar, task switcher) in sync with the
  // live wallpaper, including the dark theme. The static manifest stays Beige.
  const themeColor = doc.querySelector<HTMLMetaElement>(
    'meta[name="theme-color"]',
  );
  if (themeColor) {
    themeColor.content = desktopBackground;
  }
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

/**
 * Pick the application for a file from the association table (lower-case
 * extension), falling back to Notepad for unknown or extension-less files.
 */
export function resolveFileApp(
  path: string,
  settings?: Pick<DeskwebSettings, "fileAssociations">,
): string {
  const associations =
    settings?.fileAssociations ?? loadSettings().fileAssociations;
  const extension = fileExtension(path);
  const appId = extension ? associations[extension] : undefined;
  return typeof appId === "string" && isKnownAppId(appId) ? appId : "notepad";
}

/**
 * Change one extension's handler through `changeSettings`, so the change is
 * persisted and SETTINGS_CHANGED_EVENT fires as with any other setting.
 */
export function setFileAssociation(
  extension: string,
  appId: string,
  doc: Document = document,
  storage?: Storage,
): DeskwebSettings {
  const normalizedExtension = normalizeExtension(extension);
  const normalizedAppId = appId.trim().toLowerCase();
  const current = loadSettings(storage);
  if (!normalizedExtension || !isKnownAppId(normalizedAppId)) {
    return current;
  }
  return changeSettings(
    {
      fileAssociations: {
        ...current.fileAssociations,
        [normalizedExtension]: normalizedAppId,
      },
    },
    doc,
    storage,
  );
}

/** True when the next start-up should open the GUI instead of the DOS shell. */
export function shouldStartInGui(storage?: Storage): boolean {
  return loadSettings(storage).startMode === "gui";
}
