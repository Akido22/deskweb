import type {
  AppContext,
  AppDefinition,
  AppInstance,
  AppRegistry,
  WindowHandle,
} from "../kernel/apps";
import type { Shell } from "../shell/shell";
import type { Result, Vfs } from "../vfs";
import { Desktop } from "./desktop";
import { beginPointerDrag } from "./drag";
import {
  computeTiledRects,
  parseLayout,
  serializeLayout,
  TASKBAR_HEIGHT,
  WM_LAYOUT_STORAGE_KEY,
  type LayoutWindow,
  type Rect,
  type WindowMode,
  type WorkArea,
} from "./layout";
import { beginResize } from "./resize";
import { StartMenu } from "./startmenu";
import { Taskbar } from "./taskbar";
import { WindowView } from "./window";

export type { WindowHandle } from "../kernel/apps";

export interface WindowState {
  /** "win-<n>", monotonically growing during the session. */
  id: string;
  appId: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  minimized: boolean;
  maximized: boolean;
  prev?: { x: number; y: number; w: number; h: number };
  z: number;
}

export interface WindowInfo {
  id: string;
  appId: string;
  title: string;
  minimized: boolean;
  maximized: boolean;
  focused: boolean;
}

export interface WindowManager {
  mount(root: HTMLElement): void;
  open(appId: string, args?: unknown): WindowHandle;
  close(windowId: string): void;
  focus(windowId: string): void;
  list(): WindowInfo[];
  setMode(mode: WindowMode): void;
  getMode(): WindowMode;
  saveLayout(): Promise<Result<void>>;
  restoreLayout(): Promise<Result<void>>;
  dispose(): void;
}

export interface WindowManagerDeps {
  vfs: Vfs;
  shell: Shell;
  apps: AppRegistry;
}

interface ManagedWindow {
  state: WindowState;
  def: AppDefinition;
  view: WindowView;
  instance: AppInstance;
  handle: WindowHandle;
}

interface FloatingSnapshot {
  x: number;
  y: number;
  w: number;
  h: number;
  prev: { x: number; y: number; w: number; h: number } | undefined;
  maximized: boolean;
}

const SAVE_DEBOUNCE_MS = 200;
const DEFAULT_MIN_WIDTH = 200;
const DEFAULT_MIN_HEIGHT = 120;
const CASCADE_START = 40;
const CASCADE_STEP = 24;
const CASCADE_MODULO = 6;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function success(): Result<void> {
  return { ok: true, value: undefined };
}

function failure(message: string): Result<void> {
  return { ok: false, error: { code: "E_IO", message } };
}

/**
 * Desktop + floating/tiled window manager implementation.
 * App code is created through AppRegistry and receives an AppContext.
 */
export class WindowManagerImpl implements WindowManager {
  private readonly vfs: Vfs;
  private readonly shell: Shell;
  private readonly apps: AppRegistry;

  private root: HTMLElement | null = null;
  private doc: Document | null = null;
  private win: Window | null = null;
  private container: HTMLDivElement | null = null;
  private desktop: Desktop | null = null;
  private taskbar: Taskbar | null = null;
  private startMenu: StartMenu | null = null;

  private readonly windows = new Map<string, ManagedWindow>();
  private readonly floatingStates = new Map<string, FloatingSnapshot>();
  private focusedId: string | null = null;
  private nextWindowNumber = 1;
  private openSequence = 0;
  private mode: WindowMode = "floating";
  private mounted = false;
  private disposed = false;
  private restoring = false;

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private activePointerCleanup: (() => void) | null = null;

  constructor(deps: WindowManagerDeps) {
    this.vfs = deps.vfs;
    this.shell = deps.shell;
    this.apps = deps.apps;
  }

  mount(root: HTMLElement): void {
    if (this.mounted || this.disposed) {
      return;
    }
    this.root = root;
    this.doc = root.ownerDocument;
    this.win = this.doc.defaultView ?? window;

    this.container = this.doc.createElement("div");
    this.container.id = "wm";
    this.container.className = "wm-root";

    this.desktop = new Desktop(this.doc, {
      apps: this.apps,
      onOpenApp: (appId) => {
        this.openFromUi(appId);
      },
    });

    this.startMenu = new StartMenu(this.doc, {
      onOpenApp: (appId) => {
        this.openFromUi(appId);
      },
      onToggleMode: () => {
        this.setMode(this.mode === "floating" ? "tiled" : "floating");
      },
      onShutdown: () => {
        this.shutdown();
      },
      getModeLabel: () => (this.mode === "tiled" ? "Tiled" : "Floating"),
    });

    this.taskbar = new Taskbar(this.doc, {
      onStart: () => {
        this.startMenu?.toggle();
      },
      onWindowClick: (windowId) => {
        this.handleTaskbarClick(windowId);
      },
    });

    this.container.append(
      this.desktop.element,
      this.taskbar.element,
      this.startMenu.element,
    );
    root.append(this.container);
    this.mounted = true;

    void this.restoreLayout();
  }

  open(appId: string, args?: unknown): WindowHandle {
    if (this.disposed || !this.mounted || !this.doc || !this.desktop || !this.taskbar) {
      throw new Error("WindowManager is not mounted");
    }
    const def = this.apps.get(appId);
    if (!def) {
      console.error(`[wm] Unknown application: ${appId}`);
      throw new Error(`Unknown application: ${appId}`);
    }

    if (def.singleton === true) {
      for (const existing of this.windows.values()) {
        if (existing.state.appId === appId) {
          this.focus(existing.state.id);
          if (args !== undefined) {
            this.runCallback(
              () => existing.instance.onArgs?.(args),
              "onArgs",
            );
          }
          return existing.handle;
        }
      }
    }

    const id = `win-${this.nextWindowNumber}`;
    this.nextWindowNumber += 1;
    const rect = this.defaultWindowRect(def);
    const state: WindowState = {
      id,
      appId,
      title: def.title,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      minimized: false,
      maximized: false,
      z: 0,
    };

    const handle: WindowHandle = {
      id,
      setTitle: (title: string) => {
        this.setWindowTitle(id, title);
      },
      close: () => {
        this.close(id);
      },
      minimize: () => {
        this.minimize(id);
      },
      maximize: () => {
        this.maximize(id);
      },
      restore: () => {
        this.restore(id);
      },
      focus: () => {
        this.focus(id);
      },
      getSize: () => {
        const current = this.windows.get(id);
        return current
          ? { w: current.state.w, h: current.state.h }
          : { w: state.w, h: state.h };
      },
    };

    const view = new WindowView(this.doc, state, def, {
      onFocus: () => {
        this.focus(id);
      },
      onMinimize: () => {
        this.minimize(id);
      },
      onMaximizeToggle: () => {
        const current = this.windows.get(id);
        if (current?.state.maximized) {
          this.restore(id);
        } else {
          this.maximize(id);
        }
      },
      onClose: () => {
        this.close(id);
      },
      onDragStart: (event) => {
        this.beginDrag(id, event);
      },
      onResizeStart: (event) => {
        this.beginResize(id, event);
      },
    });

    const appContext: AppContext = {
      vfs: this.vfs,
      shell: this.shell,
      apps: this.apps,
      window: handle,
    };

    let instance: AppInstance;
    try {
      instance = def.create(appContext);
    } catch (error) {
      console.error(
        `[wm] Failed to create application ${appId}: ${describeError(error)}`,
      );
      view.dispose();
      throw error;
    }
    view.contentEl.append(instance.root);

    const managed: ManagedWindow = {
      state,
      def,
      view,
      instance,
      handle,
    };
    this.windows.set(id, managed);
    this.desktop.element.append(view.element);
    this.taskbar.addWindow(id, state.title, def.icon);
    if (args !== undefined) {
      this.runCallback(() => instance.onArgs?.(args), "onArgs");
    }

    if (this.mode === "tiled") {
      this.floatingStates.set(id, {
        x: rect.x,
        y: rect.y,
        w: rect.w,
        h: rect.h,
        prev: undefined,
        maximized: false,
      });
      this.applyTiledLayout();
    }
    this.focus(id);
    this.scheduleSave();
    return handle;
  }

  close(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win) {
      return;
    }
    const wasFocused = this.focusedId === windowId;
    this.cancelActivePointer();
    this.windows.delete(windowId);
    this.floatingStates.delete(windowId);

    if (wasFocused) {
      this.focusedId = null;
      this.runCallback(() => win.instance.onBlur?.(), "onBlur");
    }
    this.runCallback(() => win.instance.dispose?.(), "dispose");
    win.view.dispose();
    this.taskbar?.removeWindow(windowId);

    if (this.mode === "tiled") {
      this.applyTiledLayout();
    } else {
      this.updateWindowViews();
    }

    if (wasFocused) {
      const next = this.topVisibleWindow();
      if (next) {
        this.focus(next.state.id);
      } else {
        this.updateWindowViews();
      }
    }
    this.scheduleSave();
  }

  focus(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win) {
      return;
    }
    const wasMinimized = win.state.minimized;
    if (wasMinimized) {
      win.state.minimized = false;
    }

    const previousFocusedId = this.focusedId;
    let maxOtherZ = -1;
    for (const [id, other] of this.windows) {
      if (id !== windowId) {
        maxOtherZ = Math.max(maxOtherZ, other.state.z);
      }
    }
    win.state.z = maxOtherZ + 1;
    this.focusedId = windowId;

    if (this.mode === "tiled" && wasMinimized) {
      this.applyTiledLayout();
    } else {
      this.updateWindowViews();
    }

    if (previousFocusedId !== windowId) {
      if (previousFocusedId) {
        const previous = this.windows.get(previousFocusedId);
        if (previous) {
          this.runCallback(() => previous.instance.onBlur?.(), "onBlur");
        }
      }
      this.runCallback(() => win.instance.onFocus?.(), "onFocus");
    }

    this.scheduleSave();
  }

  list(): WindowInfo[] {
    const focusedId = this.focusedId;
    return Array.from(this.windows.values(), (win) => ({
      id: win.state.id,
      appId: win.state.appId,
      title: win.state.title,
      minimized: win.state.minimized,
      maximized: win.state.maximized,
      focused: win.state.id === focusedId,
    }));
  }

  setMode(mode: WindowMode): void {
    if (mode === this.mode) {
      return;
    }
    this.cancelActivePointer();

    if (mode === "tiled") {
      for (const win of this.windows.values()) {
        this.floatingStates.set(win.state.id, {
          x: win.state.x,
          y: win.state.y,
          w: win.state.w,
          h: win.state.h,
          prev: win.state.prev ? { ...win.state.prev } : undefined,
          maximized: win.state.maximized,
        });
        win.state.maximized = false;
      }
      this.mode = "tiled";
      this.startMenu?.updateModeLabel();
      this.applyTiledLayout();
    } else {
      this.mode = "floating";
      for (const win of this.windows.values()) {
        const saved = this.floatingStates.get(win.state.id);
        if (saved) {
          const rect = this.clampFloatingRect(
            win.def,
            { x: saved.x, y: saved.y, w: saved.w, h: saved.h },
          );
          win.state.x = rect.x;
          win.state.y = rect.y;
          win.state.w = rect.w;
          win.state.h = rect.h;
          win.state.maximized = saved.maximized;
          win.state.prev = saved.prev;
          if (saved.maximized) {
            const area = this.getWorkArea();
            win.state.x = 0;
            win.state.y = 0;
            win.state.w = area.w;
            win.state.h = area.h;
          }
        } else {
          const rect = this.clampFloatingRect(
            win.def,
            this.defaultWindowRect(win.def),
          );
          win.state.x = rect.x;
          win.state.y = rect.y;
          win.state.w = rect.w;
          win.state.h = rect.h;
          win.state.maximized = false;
        }
      }
      this.floatingStates.clear();
      this.startMenu?.updateModeLabel();
      this.updateWindowViews();
    }
    this.scheduleSave();
  }

  getMode(): WindowMode {
    return this.mode;
  }

  async saveLayout(): Promise<Result<void>> {
    this.clearSaveTimer();
    if (!this.win) {
      return failure("WindowManager is not mounted");
    }
    const windows: LayoutWindow[] = Array.from(
      this.windows.values(),
      (win) => ({
        appId: win.state.appId,
        x: win.state.x,
        y: win.state.y,
        w: win.state.w,
        h: win.state.h,
        minimized: win.state.minimized,
        maximized: win.state.maximized,
        z: win.state.z,
      }),
    );
    const payload = serializeLayout(this.mode, windows);
    try {
      this.win.localStorage.setItem(
        WM_LAYOUT_STORAGE_KEY,
        JSON.stringify(payload),
      );
      return success();
    } catch (error) {
      const message = describeError(error);
      console.warn(`[wm] Failed to save layout: ${message}`);
      return failure(message);
    }
  }

  async restoreLayout(): Promise<Result<void>> {
    if (!this.win) {
      return failure("WindowManager is not mounted");
    }
    this.clearSaveTimer();

    let raw: string | null;
    try {
      raw = this.win.localStorage.getItem(WM_LAYOUT_STORAGE_KEY);
    } catch (error) {
      console.warn(`[wm] Failed to read layout: ${describeError(error)}`);
      this.resetDesktop();
      return failure(describeError(error));
    }

    if (raw === null) {
      this.resetDesktop();
      return success();
    }

    const layout = parseLayout(raw);
    if (!layout) {
      console.warn("[wm] Ignoring malformed saved layout");
      this.resetDesktop();
      return success();
    }

    this.restoring = true;
    try {
      this.resetDesktop();
      for (const entry of layout.windows) {
        if (!this.apps.get(entry.appId)) {
          console.warn(
            `[wm] Skipping saved window: unknown application ${entry.appId}`,
          );
          continue;
        }
        let handle: WindowHandle;
        try {
          handle = this.open(entry.appId);
        } catch (error) {
          console.warn(
            `[wm] Failed to restore ${entry.appId}: ${describeError(error)}`,
          );
          continue;
        }
        const win = this.windows.get(handle.id);
        if (!win) {
          continue;
        }
        const rect = this.clampFloatingRect(win.def, {
          x: entry.x,
          y: entry.y,
          w: entry.w,
          h: entry.h,
        });
        win.state.x = rect.x;
        win.state.y = rect.y;
        win.state.w = rect.w;
        win.state.h = rect.h;
        win.state.minimized = false;
        win.state.maximized = false;
        win.state.prev = undefined;
        if (entry.minimized) {
          win.state.minimized = true;
        } else if (entry.maximized) {
          win.state.prev = { ...rect };
          const area = this.getWorkArea();
          win.state.x = 0;
          win.state.y = 0;
          win.state.w = area.w;
          win.state.h = area.h;
          win.state.maximized = true;
        }
        win.state.z = entry.z;
      }

      if (layout.mode === "tiled") {
        this.setMode("tiled");
      }

      const previousFocusedId = this.focusedId;
      const top = this.topVisibleWindow();
      this.focusedId = top ? top.state.id : null;
      if (previousFocusedId && previousFocusedId !== this.focusedId) {
        const previous = this.windows.get(previousFocusedId);
        if (previous) {
          this.runCallback(() => previous.instance.onBlur?.(), "onBlur");
        }
      }
      if (top) {
        this.runCallback(() => top.instance.onFocus?.(), "onFocus");
      }
      this.updateWindowViews();
    } finally {
      this.restoring = false;
    }

    return success();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.cancelActivePointer();
    this.clearSaveTimer();
    this.removeAllWindows();
    this.taskbar?.dispose();
    this.startMenu?.dispose();
    this.desktop?.dispose();
    this.container?.remove();
    this.taskbar = null;
    this.startMenu = null;
    this.desktop = null;
    this.container = null;
    this.mounted = false;
    this.focusedId = null;
  }

  /** Shutdown from the Start menu: close windows, hide WM, return to shell. */
  shutdown(): void {
    this.startMenu?.close();
    this.cancelActivePointer();
    this.removeAllWindows();
    if (this.container) {
      this.container.hidden = true;
    }
    void this.saveLayout();
    const requestExit = this.shell?.context?.requestExit;
    if (typeof requestExit === "function") {
      try {
        requestExit();
      } catch (error) {
        console.error(
          `[wm] requestExit failed: ${describeError(error)}`,
        );
      }
    }
  }

  /** Read-only copy of a window state for tests/diagnostics. */
  getState(windowId: string): WindowState | undefined {
    const win = this.windows.get(windowId);
    if (!win) {
      return undefined;
    }
    return {
      ...win.state,
      prev: win.state.prev ? { ...win.state.prev } : undefined,
    };
  }

  /** Current work area (viewport minus taskbar). */
  getWorkArea(): WorkArea {
    if (!this.root || !this.win) {
      return { w: 0, h: 0 };
    }
    const rect = this.root.getBoundingClientRect();
    const rootWidth =
      rect.width || this.root.clientWidth || this.win.innerWidth;
    const rootHeight =
      rect.height || this.root.clientHeight || this.win.innerHeight;
    return {
      w: Math.max(0, rootWidth),
      h: Math.max(0, rootHeight - TASKBAR_HEIGHT),
    };
  }

  private minimize(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win || win.state.minimized) {
      return;
    }
    const wasFocused = this.focusedId === windowId;
    if (win.state.maximized) {
      if (win.state.prev) {
        win.state.x = win.state.prev.x;
        win.state.y = win.state.prev.y;
        win.state.w = win.state.prev.w;
        win.state.h = win.state.prev.h;
      }
      win.state.maximized = false;
    }
    win.state.minimized = true;
    if (wasFocused) {
      this.focusedId = null;
    }

    if (this.mode === "tiled") {
      this.applyTiledLayout();
    } else {
      this.updateWindowViews();
    }

    if (wasFocused) {
      this.runCallback(() => win.instance.onBlur?.(), "onBlur");
      const next = this.topVisibleWindow();
      if (next) {
        this.focus(next.state.id);
      } else {
        this.updateWindowViews();
      }
    }
    this.scheduleSave();
  }

  private maximize(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win || this.mode === "tiled" || win.state.maximized) {
      return;
    }
    if (win.state.minimized) {
      win.state.minimized = false;
    }
    win.state.prev = {
      x: win.state.x,
      y: win.state.y,
      w: win.state.w,
      h: win.state.h,
    };
    const area = this.getWorkArea();
    win.state.x = 0;
    win.state.y = 0;
    win.state.w = area.w;
    win.state.h = area.h;
    win.state.maximized = true;
    this.focus(windowId);
    this.updateWindowViews();
    this.scheduleSave();
  }

  private restore(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win || this.mode === "tiled") {
      return;
    }
    let changed = false;
    if (win.state.maximized) {
      if (win.state.prev) {
        const rect = this.clampFloatingRect(win.def, win.state.prev);
        win.state.x = rect.x;
        win.state.y = rect.y;
        win.state.w = rect.w;
        win.state.h = rect.h;
      }
      win.state.maximized = false;
      changed = true;
    }
    if (win.state.minimized) {
      win.state.minimized = false;
      changed = true;
    }
    if (!changed) {
      return;
    }
    this.focus(windowId);
    this.updateWindowViews();
    this.scheduleSave();
  }

  private setWindowTitle(windowId: string, title: string): void {
    const win = this.windows.get(windowId);
    if (!win) {
      return;
    }
    win.state.title = title;
    win.view.setTitle(title);
    this.taskbar?.updateWindowTitle(windowId, title);
    this.scheduleSave();
  }

  private applyTiledLayout(): void {
    const area = this.getWorkArea();
    const active = Array.from(this.windows.values()).filter(
      (win) => !win.state.minimized,
    );
    const rects = computeTiledRects(
      active.map((win) => ({
        id: win.state.id,
        minimized: win.state.minimized,
      })),
      area,
    );
    for (const win of active) {
      const rect = rects.get(win.state.id);
      if (rect) {
        win.state.x = rect.x;
        win.state.y = rect.y;
        win.state.w = rect.w;
        win.state.h = rect.h;
      }
      win.state.maximized = false;
    }
    this.updateWindowViews();
  }

  private updateWindowViews(): void {
    for (const win of this.windows.values()) {
      win.view.applyState(win.state, {
        active: win.state.id === this.focusedId,
        tiled: this.mode === "tiled",
        resizable: win.def.resizable !== false,
      });
    }
    this.taskbar?.setActive(this.focusedId);
  }

  private refreshWindowView(win: ManagedWindow): void {
    win.view.applyState(win.state, {
      active: win.state.id === this.focusedId,
      tiled: this.mode === "tiled",
      resizable: win.def.resizable !== false,
    });
  }

  private beginDrag(windowId: string, event: PointerEvent): void {
    const win = this.windows.get(windowId);
    if (
      !win ||
      this.mode === "tiled" ||
      win.state.maximized ||
      win.state.minimized ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    this.focus(windowId);
    this.cancelActivePointer();

    const startX = win.state.x;
    const startY = win.state.y;
    const area = this.getWorkArea();
    this.activePointerCleanup = beginPointerDrag(
      event,
      (dx, dy) => {
        const x = clamp(
          startX + dx,
          0,
          Math.max(0, area.w - win.state.w),
        );
        const y = clamp(
          startY + dy,
          0,
          Math.max(0, area.h - win.state.h),
        );
        if (x === win.state.x && y === win.state.y) {
          return;
        }
        win.state.x = x;
        win.state.y = y;
        this.refreshWindowView(win);
      },
      () => {
        this.activePointerCleanup = null;
        this.scheduleSave();
      },
    );
  }

  private beginResize(windowId: string, event: PointerEvent): void {
    const win = this.windows.get(windowId);
    if (
      !win ||
      this.mode === "tiled" ||
      win.state.maximized ||
      win.state.minimized ||
      win.def.resizable === false ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    this.focus(windowId);
    this.cancelActivePointer();

    const startW = win.state.w;
    const startH = win.state.h;
    const area = this.getWorkArea();
    const minW = win.def.minSize?.w ?? DEFAULT_MIN_WIDTH;
    const minH = win.def.minSize?.h ?? DEFAULT_MIN_HEIGHT;
    this.activePointerCleanup = beginResize(
      event,
      (dx, dy) => {
        const maxW = Math.max(0, area.w - win.state.x);
        const maxH = Math.max(0, area.h - win.state.y);
        const w = Math.min(Math.max(startW + dx, minW), maxW);
        const h = Math.min(Math.max(startH + dy, minH), maxH);
        if (w === win.state.w && h === win.state.h) {
          return;
        }
        win.state.w = w;
        win.state.h = h;
        this.refreshWindowView(win);
      },
      () => {
        this.activePointerCleanup = null;
        this.scheduleSave();
      },
    );
  }

  private handleTaskbarClick(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win) {
      return;
    }
    if (win.state.minimized) {
      this.focus(windowId);
    } else if (this.focusedId === windowId) {
      this.minimize(windowId);
    } else {
      this.focus(windowId);
    }
  }

  private openFromUi(appId: string): void {
    try {
      this.open(appId);
    } catch (error) {
      console.error(`[wm] Could not open ${appId}: ${describeError(error)}`);
    }
  }

  private defaultWindowRect(def: AppDefinition): Rect {
    const area = this.getWorkArea();
    const offset =
      CASCADE_START +
      (this.openSequence % CASCADE_MODULO) * CASCADE_STEP;
    this.openSequence += 1;
    const w = Math.min(def.defaultSize.w, area.w);
    const h = Math.min(def.defaultSize.h, area.h);
    const x = Math.min(offset, Math.max(0, area.w - w));
    const y = Math.min(offset, Math.max(0, area.h - h));
    return { x, y, w, h };
  }

  private clampFloatingRect(def: AppDefinition, rect: Rect): Rect {
    const area = this.getWorkArea();
    const maxW = Math.max(0, area.w);
    const maxH = Math.max(0, area.h);
    const minWidth = def.minSize?.w ?? DEFAULT_MIN_WIDTH;
    const minHeight = def.minSize?.h ?? DEFAULT_MIN_HEIGHT;
    const effectiveMinW = Math.min(minWidth, maxW);
    const effectiveMinH = Math.min(minHeight, maxH);
    const w = Math.min(Math.max(rect.w, effectiveMinW), maxW);
    const h = Math.min(Math.max(rect.h, effectiveMinH), maxH);
    const x = clamp(rect.x, 0, Math.max(0, area.w - w));
    const y = clamp(rect.y, 0, Math.max(0, area.h - h));
    return { x, y, w, h };
  }

  private topVisibleWindow(excludeId?: string): ManagedWindow | undefined {
    let top: ManagedWindow | undefined;
    for (const [id, win] of this.windows) {
      if (win.state.minimized || id === excludeId) {
        continue;
      }
      if (!top || win.state.z > top.state.z) {
        top = win;
      }
    }
    return top;
  }

  private resetDesktop(): void {
    this.removeAllWindows();
    this.mode = "floating";
    this.focusedId = null;
    this.startMenu?.updateModeLabel();
    this.updateWindowViews();
  }

  private removeAllWindows(): void {
    this.cancelActivePointer();
    for (const win of this.windows.values()) {
      this.runCallback(() => win.instance.dispose?.(), "dispose");
      win.view.dispose();
      this.taskbar?.removeWindow(win.state.id);
    }
    this.windows.clear();
    this.floatingStates.clear();
    this.focusedId = null;
    this.taskbar?.setActive(null);
  }

  private cancelActivePointer(): void {
    if (this.activePointerCleanup) {
      this.activePointerCleanup();
      this.activePointerCleanup = null;
    }
  }

  private scheduleSave(): void {
    if (!this.mounted || this.restoring || this.disposed) {
      return;
    }
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
    }
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveLayout();
    }, SAVE_DEBOUNCE_MS);
  }

  private clearSaveTimer(): void {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  }

  private runCallback(callback: () => void, label: string): void {
    try {
      callback();
    } catch (error) {
      console.error(`[wm] ${label} callback failed: ${describeError(error)}`);
    }
  }
}

/** Convenience factory for main.ts and tests. */
export function createWindowManager(
  deps: WindowManagerDeps,
): WindowManagerImpl {
  return new WindowManagerImpl(deps);
}
