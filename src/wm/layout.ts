/**
 * WM layout persistence model and tiled layout computation.
 */

import type { DesktopRecord } from "./desktops";

export type WindowMode = "floating" | "tiled";

export const WM_LAYOUT_STORAGE_KEY = "deskweb.wm.layout";
export const TASKBAR_HEIGHT = 32;
/** Keep in sync with the `max-width: 768px` media query in wm/styles.css. */
export const MOBILE_BREAKPOINT = 768;
/** Gap between a fresh mobile window and the edges of the work area. */
export const MOBILE_WINDOW_MARGIN = 6;
export const WM_LAYOUT_VERSION = 2;

export interface LayoutWindow {
  appId: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minimized: boolean;
  maximized: boolean;
  z: number;
  /** Desktop that owns the window (missing in legacy v1 layouts). */
  desktopId?: string;
  /** Launch arguments restored through `onArgs` (e.g. `{ path }`). */
  args?: unknown;
}

export interface WindowLayout {
  version?: number;
  mode: WindowMode;
  windows: LayoutWindow[];
  desktops?: DesktopRecord[];
  activeDesktopId?: string;
}

export interface WorkArea {
  w: number;
  h: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TiledWindow {
  id: string;
  minimized: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Compute tiled rectangles for all non-minimized windows in open order.
 * 1 window: full area; 2: two columns; 3–4: 2×2; >4: 2 columns × N rows.
 */
export function computeTiledRects(
  windows: TiledWindow[],
  area: WorkArea,
): Map<string, Rect> {
  const active = windows.filter((window) => !window.minimized);
  const result = new Map<string, Rect>();
  const count = active.length;
  if (count === 0) {
    return result;
  }

  const columns = count === 1 ? 1 : 2;
  const rows =
    count === 1 ? 1 : count === 2 ? 1 : count <= 4 ? 2 : Math.ceil(count / 2);
  const cellW = Math.floor(area.w / columns);
  const cellH = Math.floor(area.h / rows);

  active.forEach((window, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = column * cellW;
    const y = row * cellH;
    const w = column === columns - 1 ? Math.max(0, area.w - x) : cellW;
    const h = row === rows - 1 ? Math.max(0, area.h - y) : cellH;
    result.set(window.id, { x, y, w, h });
  });

  return result;
}

/** Parse a serialized layout; returns null when the top-level shape is invalid. */
export function parseLayout(raw: string): WindowLayout | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(value)) {
    return null;
  }

  const mode = value["mode"];
  if (mode !== "floating" && mode !== "tiled") {
    return null;
  }
  const rawWindows = value["windows"];
  if (!Array.isArray(rawWindows)) {
    return null;
  }

  const windows: LayoutWindow[] = [];
  for (const rawWindow of rawWindows) {
    if (!isRecord(rawWindow)) {
      console.warn("[wm] Skipping malformed window in saved layout");
      continue;
    }
    const appId = rawWindow["appId"];
    const x = rawWindow["x"];
    const y = rawWindow["y"];
    const w = rawWindow["w"];
    const h = rawWindow["h"];
    const minimized = rawWindow["minimized"];
    const maximized = rawWindow["maximized"];
    const z = rawWindow["z"];

    if (
      typeof appId !== "string" ||
      appId.length === 0 ||
      !isFiniteNumber(x) ||
      !isFiniteNumber(y) ||
      !isFiniteNumber(w) ||
      !isFiniteNumber(h) ||
      typeof minimized !== "boolean" ||
      typeof maximized !== "boolean" ||
      !isFiniteNumber(z)
    ) {
      console.warn("[wm] Skipping malformed window in saved layout");
      continue;
    }

    const desktopId = rawWindow["desktopId"];
    const args = rawWindow["args"];
    windows.push({
      appId,
      x,
      y,
      w,
      h,
      minimized,
      maximized,
      z,
      desktopId: typeof desktopId === "string" ? desktopId : undefined,
      args: args === undefined ? undefined : args,
    });
  }

  const version = value["version"];
  const rawDesktops = value["desktops"];
  const rawActive = value["activeDesktopId"];
  return {
    version:
      typeof version === "number" && Number.isFinite(version)
        ? version
        : undefined,
    mode,
    windows,
    desktops: Array.isArray(rawDesktops)
      ? (rawDesktops as DesktopRecord[])
      : undefined,
    activeDesktopId: typeof rawActive === "string" ? rawActive : undefined,
  };
}

/** Create the exact JSON payload stored under deskweb.wm.layout. */
export function serializeLayout(
  mode: WindowMode,
  windows: LayoutWindow[],
  extras: Pick<WindowLayout, "desktops" | "activeDesktopId"> = {},
): WindowLayout {
  return {
    version: WM_LAYOUT_VERSION,
    mode,
    windows: windows.map((window) => ({
      appId: window.appId,
      x: window.x,
      y: window.y,
      w: window.w,
      h: window.h,
      minimized: window.minimized,
      maximized: window.maximized,
      z: window.z,
      desktopId: window.desktopId,
      args: window.args,
    })),
    desktops: extras.desktops,
    activeDesktopId: extras.activeDesktopId,
  };
}
