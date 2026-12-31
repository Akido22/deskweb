import type {
  AppContext,
  AppDefinition,
  AppInstance,
  AppRegistry,
  SystemApi,
  SystemShortcutInput,
  WindowHandle,
} from "../kernel/apps";
import {
  NOTIFICATION_EVENT,
  WINDOW_CHANGE_EVENT,
  kernelBus,
  type NotificationMessage,
} from "../kernel/bus";
import { createAppServices } from "../kernel/services";
import { t } from "../i18n";
import { profileKey } from "../profiles/store";
import {
  SETTINGS_CHANGED_EVENT,
  loadSettings,
  resolveFileApp,
  type Language,
} from "../settings/store";
import type { Shell } from "../shell/shell";
import type { Result, Vfs } from "../vfs";
import { Desktop } from "./desktop";
import { beginPointerDrag } from "./drag";
import { ContextMenu, type ContextMenuItem } from "./contextmenu";
import type { ProgramManagerWindow } from "./program-manager";
import {
  MOBILE_BREAKPOINT,
  MOBILE_WINDOW_MARGIN,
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
import { ToastStack, type ToastOptions } from "./toast";
import { WindowView } from "./window";
import {
  WindowMenu,
  type WindowMenuAction,
  type WindowMenuItem,
  type WindowMenuKind,
} from "./windowmenu";
import { UiSoundService, type UiSoundName } from "../sound/ui-sounds";
import {
  DEFAULT_DESKTOP_ID,
  DESKTOPS_CHANGED_EVENT,
  defaultDesktops,
  nextDesktopId,
  nextDesktopName,
  normalizeDesktopName,
  normalizeDesktopWallpaper,
  normalizeDesktops,
  type DesktopRecord,
} from "./desktops";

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
  /** Desktop that owns this window. */
  desktopId: string;
  /** Arguments passed to the application (restored with the session). */
  args?: unknown;
}

export interface WindowInfo {
  id: string;
  appId: string;
  title: string;
  minimized: boolean;
  maximized: boolean;
  focused: boolean;
  desktopId: string;
}

export interface WindowManager {
  mount(root: HTMLElement): void;
  open(appId: string, args?: unknown): WindowHandle;
  close(windowId: string): void;
  focus(windowId: string): void;
  list(): WindowInfo[];
  /** System API surface shared by system applications and the shell. */
  getSystemApi(): SystemApi;
  setMode(mode: WindowMode): void;
  getMode(): WindowMode;
  saveLayout(): Promise<Result<void>>;
  restoreLayout(): Promise<Result<void>>;
  /** Close every window, forget the saved layout and return to floating mode. */
  resetLayout(): void;
  /** Show a non-interactive host notification toast. */
  notify(message: string): void;
  /** Rebuild the Start menu application list after registry changes. */
  refreshApps(): void;
  /** Virtual desktops managed by the WM. */
  listDesktops(): DesktopRecord[];
  getActiveDesktopId(): string;
  switchDesktop(desktopId: string): boolean;
  createDesktop(name?: string): DesktopRecord | null;
  renameDesktop(desktopId: string, name: string): boolean;
  setDesktopWallpaper(desktopId: string, wallpaper: string | null): boolean;
  deleteDesktop(desktopId: string): boolean;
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
const SNAP_EDGE_PX = 24;

type SnapSide = "left" | "right" | "top";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  if (target.closest("input, textarea, select")) {
    return true;
  }
  return (
    (target as HTMLElement).isContentEditable === true ||
    target.closest("[contenteditable]:not([contenteditable='false'])") !== null
  );
}

function isLetterKey(event: KeyboardEvent, letter: string): boolean {
  if (event.key.toLowerCase() === letter) {
    return true;
  }
  return event.code === `Key${letter.toUpperCase()}`;
}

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

function parseNotification(payload: unknown): NotificationMessage | null {
  if (typeof payload !== "object" || payload === null) {
    return null;
  }
  const raw = payload as {
    message?: unknown;
    durationMs?: unknown;
    action?: unknown;
  };
  if (typeof raw.message !== "string" || raw.message.trim() === "") {
    return null;
  }
  let action: NotificationMessage["action"];
  if (typeof raw.action === "object" && raw.action !== null) {
    const candidate = raw.action as { label?: unknown; onClick?: unknown };
    if (
      typeof candidate.label === "string" &&
      typeof candidate.onClick === "function"
    ) {
      action = {
        label: candidate.label,
        onClick: candidate.onClick as () => void,
      };
    }
  }
  const durationMs =
    typeof raw.durationMs === "number" &&
    Number.isFinite(raw.durationMs) &&
    raw.durationMs > 0
      ? raw.durationMs
      : undefined;
  return { message: raw.message, action, durationMs };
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
  private contextMenu: ContextMenu | null = null;
  private windowMenu: WindowMenu | null = null;
  private toasts: ToastStack | null = null;
  private snapPreview: HTMLDivElement | null = null;
  private switcherEl: HTMLDivElement | null = null;

  private readonly windows = new Map<string, ManagedWindow>();
  private readonly floatingStates = new Map<string, FloatingSnapshot>();
  private focusedId: string | null = null;
  private switching: { ids: string[]; index: number } | null = null;
  private switcherEditableFocus: HTMLElement | null = null;
  private minimizeAllIds: string[] | null = null;
  private nextWindowNumber = 1;
  private openSequence = 0;
  private mode: WindowMode = "floating";
  private desktops: DesktopRecord[] = defaultDesktops();
  private activeDesktopId: string = DEFAULT_DESKTOP_ID;
  private mounted = false;
  private disposed = false;
  private restoring = false;
  private programManager = false;
  private language: Language = "en";

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private activePointerCleanup: (() => void) | null = null;
  private sounds: UiSoundService | null = null;
  private soundSuppressed = false;
  private unsubscribeNotifications: (() => void) | null = null;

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
    this.sounds = new UiSoundService(this.win);
    this.sounds.setEnabled(loadSettings(this.win.localStorage).sounds);

    this.desktop = new Desktop(this.doc, {
      apps: this.apps,
      onOpenApp: (appId) => {
        this.openFromUi(appId);
      },
      onOpenFile: (path) => {
        this.openFileFromUi(path);
      },
      onDesktopContextMenu: (x, y) => {
        this.showDesktopMenu(x, y);
      },
      onShortcutContextMenu: (shortcutId, x, y) => {
        this.showShortcutMenu(shortcutId, x, y);
      },
      getMinimizedWindows: () => this.programManagerWindows(),
      onRestoreWindow: (windowId) => {
        this.focus(windowId);
      },
    });

    this.contextMenu = new ContextMenu(this.doc);
    this.windowMenu = new WindowMenu(this.doc);

    this.startMenu = new StartMenu(this.doc, {
      onOpenApp: (appId) => {
        this.openFromUi(appId);
      },
      onCreateShortcut: (appId) => {
        this.createAppShortcut(appId);
      },
      onToggleMode: () => {
        this.setMode(this.mode === "floating" ? "tiled" : "floating");
      },
      onShutdown: () => {
        this.shutdown();
      },
      getModeLabel: () =>
        this.mode === "tiled" ? t("wm.mode.tiled") : t("wm.mode.floating"),
      onOpenChange: (open) => {
        this.taskbar?.setStartExpanded(open);
      },
      onRequestStartFocus: () => {
        this.taskbar?.focusStart();
      },
      contextMenu: this.contextMenu,
      getApps: () => this.apps.list(),
      getDesktops: () => this.listDesktops(),
      getActiveDesktopId: () => this.activeDesktopId,
      onSwitchDesktop: (desktopId) => {
        this.switchDesktop(desktopId);
      },
    });

    this.taskbar = new Taskbar(this.doc, {
      onStart: () => {
        this.toggleStartMenu();
      },
      onWindowClick: (windowId) => {
        this.handleTaskbarClick(windowId);
      },
      onWindowContextMenu: (windowId, x, y) => {
        this.showWindowMenu(windowId, x, y);
      },
      onTaskbarContextMenu: (x, y) => {
        this.showTaskbarMenu(x, y);
      },
      onMinimizeAll: () => {
        this.toggleMinimizeAll();
      },
      onOpenApp: (appId) => {
        this.openFromUi(appId);
      },
      getApp: (appId) => {
        const definition = this.apps.get(appId);
        return definition
          ? { title: definition.title, icon: definition.icon }
          : undefined;
      },
      getDesktops: () => this.listDesktops(),
      getActiveDesktopId: () => this.activeDesktopId,
      onSwitchDesktop: (desktopId) => {
        this.switchDesktop(desktopId);
      },
    });

    this.toasts = new ToastStack(this.doc);
    this.unsubscribeNotifications = kernelBus.on(
      NOTIFICATION_EVENT,
      (payload) => {
        const notification = parseNotification(payload);
        if (!notification) {
          return;
        }
        this.showToast(notification.message, {
          action: notification.action,
          durationMs: notification.durationMs,
        });
      },
    );
    this.snapPreview = this.doc.createElement("div");
    this.snapPreview.className = "wm-snap-preview";
    this.snapPreview.hidden = true;
    this.snapPreview.setAttribute("aria-hidden", "true");
    this.desktop.element.append(this.snapPreview);
    this.switcherEl = this.doc.createElement("div");
    this.switcherEl.className = "window-switcher";
    this.switcherEl.hidden = true;
    this.switcherEl.setAttribute("role", "listbox");
    this.switcherEl.setAttribute("aria-label", t("wm.switcher.title"));

    this.container.append(
      this.desktop.element,
      this.taskbar.element,
      this.startMenu.element,
      this.contextMenu.element,
      this.windowMenu.element,
      this.toasts.element,
      this.switcherEl,
    );
    root.append(this.container);
    this.mounted = true;
    this.programManager = loadSettings().programManager;
    this.applyProgramManagerMode();
    this.doc.addEventListener("keydown", this.handleKeyDown);
    this.doc.addEventListener("keyup", this.handleKeyUp);
    this.win.addEventListener("blur", this.handleWindowBlur);
    this.win.addEventListener("resize", this.handleViewportResize);
    this.language = loadSettings().language;
    this.win.addEventListener(
      SETTINGS_CHANGED_EVENT,
      this.handleSettingsChanged,
    );

    void this.restoreLayout();
  }

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (
      !this.mounted ||
      this.disposed ||
      !this.container ||
      this.container.hidden ||
      event.isComposing
    ) {
      return;
    }

    if (event.key === "Escape") {
      if (this.closeTransientUi()) {
        event.preventDefault();
      }
      return;
    }

    const altOnly = event.altKey && !event.ctrlKey && !event.metaKey;
    const noModifiers =
      !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    const ctrlAltOnly =
      event.ctrlKey && event.altKey && !event.metaKey && !event.shiftKey;

    if (ctrlAltOnly && event.key === "ArrowLeft") {
      event.preventDefault();
      this.cycleDesktop(-1);
      return;
    }
    if (ctrlAltOnly && event.key === "ArrowRight") {
      event.preventDefault();
      this.cycleDesktop(1);
      return;
    }
    if (ctrlAltOnly && /^[1-9]$/.test(event.key)) {
      const desktop = this.desktops[Number.parseInt(event.key, 10) - 1];
      if (desktop) {
        event.preventDefault();
        this.switchDesktop(desktop.id);
      }
      return;
    }

    if (altOnly && (event.key === " " || event.key === "Spacebar")) {
      const focused = this.focusedId
        ? this.windows.get(this.focusedId)
        : undefined;
      if (focused && !focused.state.minimized) {
        event.preventDefault();
        if (!event.repeat) {
          this.toggleWindowMenu(
            focused.state.id,
            "system",
            focused.view.getMenuTrigger("system"),
            "first",
          );
        }
        return;
      }
    }

    if (isEditableTarget(event.target)) {
      return;
    }

    if (event.key === "Meta" || event.key === "OS") {
      if (event.altKey || event.ctrlKey || event.shiftKey) {
        return;
      }
      event.preventDefault();
      if (!event.repeat) {
        this.toggleStartMenu();
      }
      return;
    }

    if (altOnly && (event.key === "Tab" || isLetterKey(event, "q"))) {
      event.preventDefault();
      this.cycleWindows(event.shiftKey ? -1 : 1);
      return;
    }

    if (altOnly && (event.key === "F4" || isLetterKey(event, "w"))) {
      event.preventDefault();
      if (!event.repeat) {
        this.closeFocusedWindow();
      }
      return;
    }

    if (noModifiers && event.key === "F1") {
      event.preventDefault();
      if (!event.repeat) {
        this.toggleStartMenu();
      }
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    if (this.switching && event.key === "Alt") {
      this.endSwitcher();
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.endSwitcher();
    this.windowMenu?.close();
    this.cancelActivePointer();
  };

  /**
   * Keep windows inside the work area after the viewport (or the adaptive
   * taskbar height) changes, e.g. when rotating a phone or opening devtools.
   */
  private readonly handleViewportResize = (): void => {
    if (this.disposed || !this.mounted || this.restoring) {
      return;
    }
    if (this.mode === "tiled") {
      this.applyTiledLayout();
      this.scheduleSave();
      return;
    }
    const area = this.getWorkArea();
    let changed = false;
    for (const win of this.windows.values()) {
      if (win.state.maximized) {
        if (
          win.state.x !== 0 ||
          win.state.y !== 0 ||
          win.state.w !== area.w ||
          win.state.h !== area.h
        ) {
          win.state.x = 0;
          win.state.y = 0;
          win.state.w = area.w;
          win.state.h = area.h;
          changed = true;
        }
        continue;
      }
      const rect = this.clampFloatingRect(win.def, win.state);
      if (
        rect.x !== win.state.x ||
        rect.y !== win.state.y ||
        rect.w !== win.state.w ||
        rect.h !== win.state.h
      ) {
        win.state.x = rect.x;
        win.state.y = rect.y;
        win.state.w = rect.w;
        win.state.h = rect.h;
        changed = true;
      }
    }
    if (changed) {
      this.updateWindowViews();
      this.scheduleSave();
    }
  };

  private closeTransientUi(): boolean {
    let closed = false;
    if (this.windowMenu?.isOpen()) {
      this.windowMenu.close();
      closed = true;
    }
    if (this.contextMenu?.isOpen()) {
      this.contextMenu.close();
      closed = true;
    }
    if (this.switching) {
      this.endSwitcher();
      closed = true;
    }
    if (this.startMenu?.isOpen()) {
      this.startMenu.close();
      closed = true;
    }
    return closed;
  }

  private toggleStartMenu(): void {
    if (this.programManager) {
      return;
    }
    this.windowMenu?.close();
    this.contextMenu?.close();
    this.endSwitcher();
    this.startMenu?.toggle();
  }

  private closeFocusedWindow(): void {
    if (!this.focusedId) {
      return;
    }
    this.windowMenu?.close();
    this.contextMenu?.close();
    this.close(this.focusedId);
  }

  private cycleWindows(direction: 1 | -1): void {
    this.windowMenu?.close();
    this.contextMenu?.close();
    this.startMenu?.close();

    const visible = Array.from(this.windows.values())
      .filter(
        (win) =>
          !win.state.minimized && win.state.desktopId === this.activeDesktopId,
      )
      .sort((a, b) => b.state.z - a.state.z);
    if (visible.length === 0) {
      this.endSwitcher();
      return;
    }

    if (!this.switching) {
      const focusedIndex = visible.findIndex(
        (win) => win.state.id === this.focusedId,
      );
      if (focusedIndex > 0) {
        const focused = visible[focusedIndex];
        if (focused) {
          visible.splice(focusedIndex, 1);
          visible.unshift(focused);
        }
      }
      this.switching = {
        ids: visible.map((win) => win.state.id),
        index: focusedIndex === -1 ? -1 : 0,
      };
    }

    const session = this.switching;
    session.ids = session.ids.filter((id) => {
      const win = this.windows.get(id);
      return win !== undefined && !win.state.minimized;
    });
    const count = session.ids.length;
    if (count === 0) {
      this.endSwitcher();
      return;
    }
    session.index = (((session.index + direction) % count) + count) % count;
    const targetId = session.ids[session.index];
    if (!targetId) {
      this.endSwitcher();
      return;
    }
    this.focus(targetId);
    this.blurEditableForSwitcher();
    this.showSwitcher();
  }

  private cycleDesktop(direction: 1 | -1): void {
    if (this.desktops.length <= 1) {
      return;
    }
    const index = this.desktops.findIndex(
      (desktop) => desktop.id === this.activeDesktopId,
    );
    if (index < 0) {
      return;
    }
    const next =
      (index + direction + this.desktops.length) % this.desktops.length;
    const desktop = this.desktops[next];
    if (desktop) {
      this.switchDesktop(desktop.id);
    }
  }

  /**
   * Apps such as Notepad and Terminal focus their editor when their window
   * gains focus. While cycling, keep keyboard focus on a non-editable target
   * so the next shortcut is still handled; the editor focus is restored when
   * the switcher closes.
   */
  private blurEditableForSwitcher(): void {
    const active = this.doc?.activeElement ?? null;
    if (active instanceof HTMLElement && isEditableTarget(active)) {
      this.switcherEditableFocus = active;
      active.blur();
    }
  }

  private showSwitcher(): void {
    const session = this.switching;
    const element = this.switcherEl;
    if (!session || !element || !this.doc) {
      return;
    }
    element.replaceChildren();
    const title = this.doc.createElement("div");
    title.className = "window-switcher-title";
    title.textContent = t("wm.switcher.title");
    element.append(title);
    for (const [index, id] of session.ids.entries()) {
      const win = this.windows.get(id);
      if (!win) {
        continue;
      }
      const item = this.doc.createElement("div");
      item.className = "window-switcher-item";
      item.dataset["windowId"] = id;
      item.textContent = win.state.title;
      if (index === session.index) {
        item.classList.add("window-switcher-active");
      }
      element.append(item);
    }
    element.hidden = false;
  }

  private endSwitcher(): void {
    const editableFocus = this.switcherEditableFocus;
    this.switcherEditableFocus = null;
    this.switching = null;
    if (this.switcherEl) {
      this.switcherEl.hidden = true;
      this.switcherEl.replaceChildren();
    }
    if (editableFocus?.isConnected) {
      const focused = this.focusedId
        ? this.windows.get(this.focusedId)
        : undefined;
      if (focused?.view.element.contains(editableFocus)) {
        editableFocus.focus();
      }
    }
  }

  open(appId: string, args?: unknown): WindowHandle {
    if (
      this.disposed ||
      !this.mounted ||
      !this.doc ||
      !this.desktop ||
      !this.taskbar
    ) {
      throw new Error("WindowManager is not mounted");
    }
    const def = this.apps.get(appId);
    if (!def) {
      console.error(`[wm] Unknown application: ${appId}`);
      throw new Error(`Unknown application: ${appId}`);
    }

    if (def.singleton === true) {
      for (const existing of this.windows.values()) {
        if (
          existing.state.appId === appId &&
          existing.state.desktopId === this.activeDesktopId
        ) {
          this.focus(existing.state.id);
          if (args !== undefined) {
            existing.state.args = args;
            this.runCallback(() => existing.instance.onArgs?.(args), "onArgs");
            this.scheduleSave();
          }
          return existing.handle;
        }
      }
    }

    const id = `win-${this.nextWindowNumber}`;
    this.nextWindowNumber += 1;
    // Start the cascade from the default offset once the desktop is empty.
    if (this.windows.size === 0) {
      this.openSequence = 0;
    }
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
      desktopId: this.activeDesktopId,
      args,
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
      onMenuToggle: (menu, trigger, initialFocus) => {
        this.toggleWindowMenu(id, menu, trigger, initialFocus);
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
      ...createAppServices(def.id, {
        storageNamespace: def.storageNamespace,
        vfs: this.vfs,
      }),
      system: this.getSystemApi(),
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
    if (state.desktopId === this.activeDesktopId) {
      this.taskbar.addWindow(id, state.title, def.icon, state.appId);
    }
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
    this.playSound("open");
    return handle;
  }

  close(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win) {
      return;
    }
    this.windowMenu?.close();
    const wasFocused = this.focusedId === windowId;
    this.cancelActivePointer();
    this.windows.delete(windowId);
    this.floatingStates.delete(windowId);
    if (this.minimizeAllIds) {
      this.minimizeAllIds = this.minimizeAllIds.filter((id) => id !== windowId);
      if (this.minimizeAllIds.length === 0) {
        this.minimizeAllIds = null;
        this.taskbar?.setMinimizeAllActive(false);
      }
    }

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
    this.playSound("close");
  }

  focus(windowId: string): void {
    const win = this.windows.get(windowId);
    if (!win) {
      return;
    }
    if (win.state.desktopId !== this.activeDesktopId) {
      this.switchDesktop(win.state.desktopId);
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
    this.focusWindowDom(win);

    this.scheduleSave();
    if (wasMinimized) {
      this.playSound("restore");
    }
  }

  /**
   * Keep keyboard focus inside the active window when it was activated from
   * chrome (Start menu, taskbar, desktop) and the app did not focus a control
   * itself. Never steal focus from a modal dialog or from a control that is
   * already inside the window.
   */
  private focusWindowDom(win: ManagedWindow): void {
    if (!this.container || this.container.hidden || win.view.element.hidden) {
      return;
    }
    const active = this.doc?.activeElement ?? null;
    if (win.view.element.contains(active)) {
      return;
    }
    if (active instanceof Element && active.closest('[aria-modal="true"]')) {
      return;
    }
    win.view.element.focus({ preventScroll: true });
  }

  list(): WindowInfo[] {
    const focusedId = this.focusedId;
    return Array.from(this.windows.values())
      .filter((win) => win.state.desktopId === this.activeDesktopId)
      .map((win) => ({
        id: win.state.id,
        appId: win.state.appId,
        title: win.state.title,
        minimized: win.state.minimized,
        maximized: win.state.maximized,
        focused: win.state.id === focusedId,
        desktopId: win.state.desktopId,
      }));
  }

  getSystemApi(): SystemApi {
    return {
      listWindows: () => this.list(),
      closeWindow: (windowId: string) => {
        this.close(windowId);
      },
      listDesktops: () => this.listDesktops(),
      getActiveDesktopId: () => this.activeDesktopId,
      switchDesktop: (desktopId: string) => this.switchDesktop(desktopId),
      createDesktop: (name?: string) => this.createDesktop(name),
      renameDesktop: (desktopId: string, name: string) =>
        this.renameDesktop(desktopId, name),
      setDesktopWallpaper: (desktopId: string, wallpaper: string | null) =>
        this.setDesktopWallpaper(desktopId, wallpaper),
      deleteDesktop: (desktopId: string) => this.deleteDesktop(desktopId),
      createDesktopShortcut: (input: SystemShortcutInput) =>
        this.createDesktopShortcut(input),
    };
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
          const rect = this.clampFloatingRect(win.def, {
            x: saved.x,
            y: saved.y,
            w: saved.w,
            h: saved.h,
          });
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
        desktopId: win.state.desktopId,
        args: win.state.args,
      }),
    );
    const payload = serializeLayout(this.mode, windows, {
      desktops: this.desktops.map((desktop) => ({ ...desktop })),
      activeDesktopId: this.activeDesktopId,
    });
    try {
      this.win.localStorage.setItem(
        profileKey(WM_LAYOUT_STORAGE_KEY),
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
      raw = this.win.localStorage.getItem(profileKey(WM_LAYOUT_STORAGE_KEY));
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

    const restoreWindows = loadSettings(this.win.localStorage).restoreSession;
    this.restoring = true;
    try {
      this.resetDesktop();
      this.desktops = normalizeDesktops(layout.desktops);
      const requestedActive = layout.activeDesktopId;
      this.activeDesktopId =
        requestedActive &&
        this.desktops.some((desktop) => desktop.id === requestedActive)
          ? requestedActive
          : (this.desktops[0]?.id ?? DEFAULT_DESKTOP_ID);

      if (restoreWindows) {
        for (const entry of layout.windows) {
          if (!this.apps.get(entry.appId)) {
            console.warn(
              `[wm] Skipping saved window: unknown application ${entry.appId}`,
            );
            continue;
          }
          const desktopId =
            entry.desktopId &&
            this.desktops.some((desktop) => desktop.id === entry.desktopId)
              ? entry.desktopId
              : this.activeDesktopId;
          // Temporarily make the owning desktop active so `open` creates the
          // window there; the final active desktop is applied below.
          this.activeDesktopId = desktopId;
          let handle: WindowHandle;
          try {
            handle = this.open(entry.appId, entry.args);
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
      }

      this.activeDesktopId = this.desktops.some(
        (desktop) => desktop.id === this.activeDesktopId,
      )
        ? this.activeDesktopId
        : (this.desktops[0]?.id ?? DEFAULT_DESKTOP_ID);
      this.activeDesktopId =
        requestedActive &&
        !this.desktops.some((desktop) => desktop.id === this.activeDesktopId)
          ? (this.desktops[0]?.id ?? DEFAULT_DESKTOP_ID)
          : this.activeDesktopId;
      if (
        requestedActive &&
        this.desktops.some((desktop) => desktop.id === requestedActive)
      ) {
        this.activeDesktopId = requestedActive;
      }

      if (restoreWindows && layout.mode === "tiled") {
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
      this.syncTaskbar();
      this.updateWindowViews();
      this.applyDesktopWallpaper();
      this.notifyDesktopsChanged();
    } finally {
      this.restoring = false;
    }

    return success();
  }

  resetLayout(): void {
    if (this.disposed || !this.mounted) {
      return;
    }
    this.clearSaveTimer();
    this.resetDesktop();
    this.desktops = defaultDesktops();
    this.activeDesktopId = DEFAULT_DESKTOP_ID;
    this.applyDesktopWallpaper();
    this.syncTaskbar();
    this.notifyDesktopsChanged();
    this.nextWindowNumber = 1;
    this.openSequence = 0;
    try {
      this.win?.localStorage.removeItem(profileKey(WM_LAYOUT_STORAGE_KEY));
    } catch (error) {
      console.warn(`[wm] Failed to clear layout: ${describeError(error)}`);
    }
  }

  notify(message: string): void {
    this.showToast(message);
  }

  private showToast(message: string, options: ToastOptions = {}): void {
    if (
      this.disposed ||
      !this.toasts ||
      typeof message !== "string" ||
      message.trim() === ""
    ) {
      return;
    }
    this.toasts.show(message, options);
    this.playSound("notify");
  }

  private playSound(name: UiSoundName): void {
    if (this.disposed || this.restoring || this.soundSuppressed) {
      return;
    }
    this.sounds?.play(name);
  }

  refreshApps(): void {
    if (this.disposed) {
      return;
    }
    this.startMenu?.refreshApps();
    this.desktop?.refreshProgramManager();
  }

  listDesktops(): DesktopRecord[] {
    return this.desktops.map((desktop) => ({ ...desktop }));
  }

  getActiveDesktopId(): string {
    return this.activeDesktopId;
  }

  switchDesktop(desktopId: string): boolean {
    if (!this.mounted || !this.desktop) {
      return false;
    }
    if (!this.desktops.some((desktop) => desktop.id === desktopId)) {
      return false;
    }
    if (desktopId === this.activeDesktopId) {
      return true;
    }
    this.cancelActivePointer();
    this.contextMenu?.close();
    this.startMenu?.close();
    const previousFocusedId = this.focusedId;
    this.activeDesktopId = desktopId;
    this.focusedId = null;
    this.applyDesktopWallpaper();
    if (previousFocusedId) {
      const previous = this.windows.get(previousFocusedId);
      if (previous) {
        this.runCallback(() => previous.instance.onBlur?.(), "onBlur");
      }
    }
    this.syncTaskbar();
    if (this.mode === "tiled") {
      this.applyTiledLayout();
    }
    const top = this.topVisibleWindow();
    if (top) {
      this.focusedId = top.state.id;
      this.runCallback(() => top.instance.onFocus?.(), "onFocus");
    }
    this.updateWindowViews();
    this.notifyDesktopsChanged();
    this.scheduleSave();
    return true;
  }

  createDesktop(name?: string): DesktopRecord | null {
    if (!this.mounted || this.disposed) {
      return null;
    }
    if (this.desktops.length >= 9) {
      return null;
    }
    const id = nextDesktopId(this.desktops);
    const desktop: DesktopRecord = {
      id,
      name: normalizeDesktopName(
        name,
        nextDesktopName(this.desktops, (index) =>
          t("wm.desktop.defaultName", { n: index }),
        ),
      ),
    };
    this.desktops.push(desktop);
    this.refreshDesktopChrome();
    this.notifyDesktopsChanged();
    this.scheduleSave();
    return { ...desktop };
  }

  renameDesktop(desktopId: string, name: string): boolean {
    const desktop = this.desktops.find((entry) => entry.id === desktopId);
    if (!desktop) {
      return false;
    }
    const next = normalizeDesktopName(name, desktop.name);
    if (next === desktop.name) {
      return false;
    }
    desktop.name = next;
    this.refreshDesktopChrome();
    this.notifyDesktopsChanged();
    this.scheduleSave();
    return true;
  }

  setDesktopWallpaper(desktopId: string, wallpaper: string | null): boolean {
    const desktop = this.desktops.find((entry) => entry.id === desktopId);
    if (!desktop) {
      return false;
    }
    const next =
      wallpaper === null ? undefined : normalizeDesktopWallpaper(wallpaper);
    if (wallpaper !== null && next === undefined) {
      return false;
    }
    if (desktop.wallpaper !== next) {
      desktop.wallpaper = next;
      if (desktop.id === this.activeDesktopId) {
        this.applyDesktopWallpaper();
      }
      this.notifyDesktopsChanged();
      this.scheduleSave();
    }
    return true;
  }

  deleteDesktop(desktopId: string): boolean {
    if (desktopId === DEFAULT_DESKTOP_ID || this.desktops.length <= 1) {
      return false;
    }
    const index = this.desktops.findIndex((entry) => entry.id === desktopId);
    if (index < 0) {
      return false;
    }
    if (this.activeDesktopId === desktopId) {
      const fallback = this.desktops[index === 0 ? 1 : 0] ?? this.desktops[0];
      if (!fallback) {
        return false;
      }
      this.switchDesktop(fallback.id);
    }
    const doomed = Array.from(this.windows.values())
      .filter((win) => win.state.desktopId === desktopId)
      .map((win) => win.state.id);
    for (const windowId of doomed) {
      this.close(windowId);
    }
    this.desktops = this.desktops.filter((entry) => entry.id !== desktopId);
    this.refreshDesktopChrome();
    this.notifyDesktopsChanged();
    this.scheduleSave();
    return true;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.doc?.removeEventListener("keydown", this.handleKeyDown);
    this.doc?.removeEventListener("keyup", this.handleKeyUp);
    this.win?.removeEventListener("blur", this.handleWindowBlur);
    this.win?.removeEventListener("resize", this.handleViewportResize);
    this.win?.removeEventListener(
      SETTINGS_CHANGED_EVENT,
      this.handleSettingsChanged,
    );
    this.unsubscribeNotifications?.();
    this.unsubscribeNotifications = null;
    this.sounds?.dispose();
    this.sounds = null;
    this.endSwitcher();
    this.cancelActivePointer();
    this.clearSaveTimer();
    this.removeAllWindows();
    this.taskbar?.dispose();
    this.startMenu?.dispose();
    this.contextMenu?.dispose();
    this.windowMenu?.dispose();
    this.toasts?.dispose();
    this.desktop?.dispose();
    this.container?.remove();
    this.taskbar = null;
    this.startMenu = null;
    this.contextMenu = null;
    this.windowMenu = null;
    this.toasts = null;
    this.snapPreview = null;
    this.switcherEl = null;
    this.desktop = null;
    this.container = null;
    this.mounted = false;
    this.focusedId = null;
    this.minimizeAllIds = null;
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
        console.error(`[wm] requestExit failed: ${describeError(error)}`);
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
      h: Math.max(0, rootHeight - this.getTaskbarHeight()),
    };
  }

  /** Measure the adaptive taskbar; fall back to the classic 32 px in tests. */
  private getTaskbarHeight(): number {
    if (this.programManager) {
      return 0;
    }
    const element = this.taskbar?.element;
    if (!element) {
      return TASKBAR_HEIGHT;
    }
    const measured =
      element.getBoundingClientRect().height || element.offsetHeight;
    return measured > 0 ? measured : TASKBAR_HEIGHT;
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
    this.playSound("minimize");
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
    this.desktop?.refreshProgramManager();
    this.scheduleSave();
  }

  /** Sync the sound preference and refresh labels on a live language switch. */
  private readonly handleSettingsChanged = (): void => {
    const settings = loadSettings();
    this.sounds?.setEnabled(settings.sounds);
    this.applyDesktopWallpaper();
    if (settings.programManager !== this.programManager) {
      this.programManager = settings.programManager;
      this.applyProgramManagerMode();
    }
    if (settings.language === this.language) {
      return;
    }
    this.language = settings.language;
    this.refreshLanguage();
  };

  /**
   * Relabel the whole desktop in place after a live language switch: shell
   * chrome, window titles and each app's own UI. No window is re-created.
   */
  private refreshLanguage(): void {
    this.windowMenu?.close();
    this.contextMenu?.close();
    this.desktop?.refreshLabels();
    this.startMenu?.refreshLabels();
    this.taskbar?.refreshLabels();
    // Update every title first so apps that read window titles (Task Manager)
    // already see the new language when their own callback runs.
    for (const win of this.windows.values()) {
      const title = win.def.title;
      if (title !== win.state.title) {
        win.state.title = title;
        win.view.setTitle(title);
        this.taskbar?.updateWindowTitle(win.state.id, title);
      }
      win.view.refreshLabels();
    }
    for (const win of this.windows.values()) {
      this.runCallback(
        () => win.instance.onLanguageChange?.(),
        "onLanguageChange",
      );
    }
    this.scheduleSave();
  }

  private applyTiledLayout(): void {
    const area = this.getWorkArea();
    const active = Array.from(this.windows.values()).filter(
      (win) =>
        !win.state.minimized && win.state.desktopId === this.activeDesktopId,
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
      win.view.element.hidden =
        win.state.minimized || win.state.desktopId !== this.activeDesktopId;
    }
    this.taskbar?.setActive(this.focusedId);
    this.desktop?.refreshProgramManager();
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
      event.button !== 0 ||
      event.isPrimary === false
    ) {
      return;
    }
    event.preventDefault();
    this.focus(windowId);
    this.cancelActivePointer();

    const startX = win.state.x;
    const startY = win.state.y;
    const area = this.getWorkArea();
    const cleanup = beginPointerDrag(
      event,
      (dx, dy, moveEvent) => {
        const x = clamp(startX + dx, 0, Math.max(0, area.w - win.state.w));
        const y = clamp(startY + dy, 0, Math.max(0, area.h - win.state.h));
        this.updateSnapPreview(
          this.snapSideAt(moveEvent.clientX, moveEvent.clientY),
        );
        if (x === win.state.x && y === win.state.y) {
          return;
        }
        win.state.x = x;
        win.state.y = y;
        this.refreshWindowView(win);
      },
      (endEvent) => {
        const side =
          endEvent.type === "pointercancel"
            ? null
            : this.snapSideAt(endEvent.clientX, endEvent.clientY);
        this.updateSnapPreview(null);
        this.activePointerCleanup = null;
        if (side) {
          this.applySnap(win, side);
        }
        this.scheduleSave();
      },
    );
    this.activePointerCleanup = () => {
      cleanup();
      this.updateSnapPreview(null);
      this.activePointerCleanup = null;
    };
  }

  private getWorkAreaOrigin(): { left: number; top: number } {
    if (!this.root) {
      return { left: 0, top: 0 };
    }
    const rect = this.root.getBoundingClientRect();
    return { left: rect.left, top: rect.top };
  }

  private snapSideAt(clientX: number, clientY: number): SnapSide | null {
    if (this.mode === "tiled") {
      return null;
    }
    const area = this.getWorkArea();
    if (area.w <= 0 || area.h <= 0) {
      return null;
    }
    const origin = this.getWorkAreaOrigin();
    if (
      clientX < origin.left ||
      clientX > origin.left + area.w ||
      clientY < origin.top ||
      clientY > origin.top + area.h
    ) {
      return null;
    }
    if (clientY <= origin.top + SNAP_EDGE_PX) {
      return "top";
    }
    if (clientX <= origin.left + SNAP_EDGE_PX) {
      return "left";
    }
    if (clientX >= origin.left + area.w - SNAP_EDGE_PX) {
      return "right";
    }
    return null;
  }

  private updateSnapPreview(side: SnapSide | null): void {
    const preview = this.snapPreview;
    if (!preview) {
      return;
    }
    if (!side) {
      preview.hidden = true;
      delete preview.dataset["side"];
      return;
    }
    const area = this.getWorkArea();
    const half = Math.floor(area.w / 2);
    let x = 0;
    const y = 0;
    let w = area.w;
    const h = area.h;
    if (side === "left") {
      w = half;
    } else if (side === "right") {
      x = half;
      w = area.w - half;
    }
    preview.hidden = false;
    preview.dataset["side"] = side;
    preview.style.left = `${x}px`;
    preview.style.top = `${y}px`;
    preview.style.width = `${w}px`;
    preview.style.height = `${h}px`;
  }

  private applySnap(win: ManagedWindow, side: SnapSide): void {
    if (this.mode === "tiled" || win.state.minimized) {
      return;
    }
    if (side === "top") {
      if (win.state.maximized) {
        return;
      }
      this.maximize(win.state.id);
      this.toasts?.show(t("wm.toast.snapTop"));
      return;
    }
    const area = this.getWorkArea();
    const half = Math.floor(area.w / 2);
    win.state.x = side === "left" ? 0 : half;
    win.state.y = 0;
    win.state.w = side === "left" ? half : area.w - half;
    win.state.h = area.h;
    win.state.maximized = false;
    win.state.prev = undefined;
    this.focus(win.state.id);
    this.updateWindowViews();
    this.toasts?.show(
      side === "left" ? t("wm.toast.snapLeft") : t("wm.toast.snapRight"),
    );
    this.scheduleSave();
  }

  private beginResize(windowId: string, event: PointerEvent): void {
    const win = this.windows.get(windowId);
    if (
      !win ||
      this.mode === "tiled" ||
      win.state.maximized ||
      win.state.minimized ||
      win.def.resizable === false ||
      event.button !== 0 ||
      event.isPrimary === false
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

  /** Toggle the shared system/window dropdown anchored to a real trigger. */
  private toggleWindowMenu(
    windowId: string,
    kind: WindowMenuKind,
    trigger: HTMLElement,
    initialFocus: "first" | "last",
  ): void {
    const win = this.windows.get(windowId);
    const menu = this.windowMenu;
    if (!win || !menu) {
      return;
    }
    if (menu.isOpenFor(trigger)) {
      menu.close({ restoreFocus: true });
      return;
    }
    this.contextMenu?.close();
    this.startMenu?.close();
    this.endSwitcher();
    menu.open({
      label:
        kind === "system" ? t("wm.menu.system.aria") : t("wm.menu.window.aria"),
      items: this.buildWindowMenuItems(win, kind),
      trigger,
      initialFocus,
      onSelect: (action) => {
        this.runWindowMenuAction(windowId, action);
      },
      onFocusFallback: () => {
        this.taskbar?.focusStart();
      },
    });
  }

  /** Every entry is derived from live WM state and maps to a real action. */
  private buildWindowMenuItems(
    win: ManagedWindow,
    kind: WindowMenuKind,
  ): WindowMenuItem[] {
    const activeDesktop = this.activeDesktopId;
    const visible = Array.from(this.windows.values()).filter(
      (candidate) =>
        !candidate.state.minimized &&
        candidate.state.desktopId === activeDesktop,
    );
    const minimized = Array.from(this.windows.values()).filter(
      (candidate) =>
        candidate.state.minimized &&
        candidate.state.desktopId === activeDesktop,
    );
    const hasNext = this.nextVisibleWindow(win.state.id) !== undefined;
    const tiled = this.mode === "tiled";
    if (kind === "system") {
      return [
        {
          action: "restore",
          label: t("wm.menu.restore"),
          disabled: tiled || !win.state.maximized,
        },
        { action: "minimize", label: t("wm.menu.minimize") },
        {
          action: "maximize",
          label: t("wm.menu.maximize"),
          disabled: tiled || win.state.maximized,
        },
        {
          action: "close",
          label: t("wm.menu.close"),
          shortcut: "Alt+W",
          separatorBefore: true,
        },
        {
          action: "next",
          label: t("wm.menu.next"),
          shortcut: "Alt+Q",
          disabled: !hasNext,
        },
      ];
    }
    return [
      {
        action: "next",
        label: t("wm.menu.nextWindow"),
        shortcut: "Alt+Q",
        disabled: !hasNext,
      },
      {
        action: "minimize-all",
        label: t("wm.menu.minimizeAll"),
        disabled: visible.length === 0,
      },
      {
        action: "restore-all",
        label: t("wm.menu.restoreAll"),
        disabled: minimized.length === 0,
      },
      {
        action: "toggle-mode",
        label: tiled ? t("wm.menu.floatWindows") : t("wm.menu.tileWindows"),
        separatorBefore: true,
      },
      {
        action: "close",
        label: t("wm.menu.close"),
        shortcut: "Alt+W",
        separatorBefore: true,
      },
    ];
  }

  private runWindowMenuAction(
    windowId: string,
    action: WindowMenuAction,
  ): void {
    if (action === "restore") {
      this.restore(windowId);
    } else if (action === "minimize") {
      this.minimize(windowId);
    } else if (action === "maximize") {
      this.maximize(windowId);
    } else if (action === "close") {
      this.close(windowId);
    } else if (action === "next") {
      const target = this.nextVisibleWindow(windowId);
      if (target) {
        this.focus(target.state.id);
      }
    } else if (action === "minimize-all") {
      this.minimizeAllWindows();
    } else if (action === "restore-all") {
      this.restoreAllWindows();
    } else if (action === "toggle-mode") {
      this.setMode(this.mode === "tiled" ? "floating" : "tiled");
    }
  }

  /** Top-most visible window on the active desktop other than `excludeId`. */
  private nextVisibleWindow(excludeId: string): ManagedWindow | undefined {
    return Array.from(this.windows.values())
      .filter(
        (candidate) =>
          candidate.state.id !== excludeId &&
          !candidate.state.minimized &&
          candidate.state.desktopId === this.activeDesktopId,
      )
      .sort((a, b) => b.state.z - a.state.z)[0];
  }

  private showWindowMenu(windowId: string, x: number, y: number): void {
    const win = this.windows.get(windowId);
    if (!win || !this.contextMenu) {
      return;
    }
    const items: ContextMenuItem[] = [
      {
        label: win.state.minimized
          ? t("wm.menu.restore")
          : t("wm.menu.minimize"),
        action: "window-toggle-minimize",
      },
      {
        label: win.state.maximized
          ? t("wm.menu.restore")
          : t("wm.menu.maximize"),
        action: "window-toggle-maximize",
        disabled: this.mode === "tiled",
      },
      { label: t("wm.menu.close"), action: "window-close" },
    ];
    this.contextMenu.show(
      items,
      x,
      y,
      (action) => {
        const current = this.windows.get(windowId);
        if (!current) {
          return;
        }
        if (action === "window-toggle-minimize") {
          if (current.state.minimized) {
            this.focus(windowId);
          } else {
            this.minimize(windowId);
          }
        } else if (action === "window-toggle-maximize") {
          if (current.state.maximized) {
            this.restore(windowId);
          } else {
            this.maximize(windowId);
          }
        } else if (action === "window-close") {
          this.close(windowId);
        }
      },
      {
        ariaLabel: t("wm.menu.window.aria"),
        onFocusFallback: () => this.taskbar?.focusStart(),
      },
    );
  }

  private showTaskbarMenu(x: number, y: number): void {
    if (!this.contextMenu) {
      return;
    }
    const items: ContextMenuItem[] = [
      { label: t("wm.menu.minimizeAll"), action: "minimize-all" },
      { label: t("wm.menu.restoreAll"), action: "restore-all" },
      {
        label: t("wm.mode.label", {
          mode:
            this.mode === "tiled" ? t("wm.mode.tiled") : t("wm.mode.floating"),
        }),
        action: "toggle-mode",
      },
      { label: t("wm.menu.shutdown"), action: "shutdown" },
    ];
    this.contextMenu.show(
      items,
      x,
      y,
      (action) => {
        if (action === "minimize-all") {
          this.minimizeAllWindows();
        } else if (action === "restore-all") {
          this.restoreAllWindows();
        } else if (action === "toggle-mode") {
          this.setMode(this.mode === "tiled" ? "floating" : "tiled");
        } else if (action === "shutdown") {
          this.shutdown();
        }
      },
      {
        ariaLabel: t("wm.menu.taskbar.aria"),
        onFocusFallback: () => this.taskbar?.focusStart(),
      },
    );
  }

  private toggleMinimizeAll(): void {
    if (this.minimizeAllIds !== null) {
      this.restoreMinimizeAll();
    } else {
      this.minimizeAllWindows();
    }
  }

  private minimizeAllWindows(): void {
    const visible = Array.from(this.windows.values()).filter(
      (win) =>
        !win.state.minimized && win.state.desktopId === this.activeDesktopId,
    );
    if (visible.length === 0) {
      return;
    }
    this.minimizeAllIds = visible.map((win) => win.state.id);
    this.soundSuppressed = true;
    try {
      for (const win of visible) {
        this.minimize(win.state.id);
      }
    } finally {
      this.soundSuppressed = false;
    }
    this.playSound("minimize");
    this.taskbar?.setMinimizeAllActive(true);
    this.toasts?.show(t("wm.toast.minimized"));
  }

  private restoreMinimizeAll(): void {
    const ids = this.minimizeAllIds ?? [];
    this.minimizeAllIds = null;
    this.taskbar?.setMinimizeAllActive(false);
    let restored = 0;
    this.soundSuppressed = true;
    try {
      for (const id of ids) {
        const win = this.windows.get(id);
        if (win?.state.minimized) {
          this.focus(id);
          restored += 1;
        }
      }
    } finally {
      this.soundSuppressed = false;
    }
    if (restored > 0) {
      this.playSound("restore");
      this.toasts?.show(t("wm.toast.restored"));
    }
    this.scheduleSave();
  }

  private restoreAllWindows(): void {
    this.minimizeAllIds = null;
    this.taskbar?.setMinimizeAllActive(false);
    const minimized = Array.from(this.windows.values()).filter(
      (win) =>
        win.state.minimized && win.state.desktopId === this.activeDesktopId,
    );
    if (minimized.length === 0) {
      return;
    }
    this.soundSuppressed = true;
    try {
      for (const win of minimized) {
        this.focus(win.state.id);
      }
    } finally {
      this.soundSuppressed = false;
    }
    this.playSound("restore");
    this.toasts?.show(t("wm.toast.restored"));
    this.scheduleSave();
  }

  private openFileFromUi(path: string): void {
    const appId = resolveFileApp(path);
    try {
      this.open(appId, { path });
    } catch (error) {
      console.error(
        `[wm] Could not open file ${path}: ${describeError(error)}`,
      );
    }
  }

  private createAppShortcut(appId: string): boolean {
    const created = this.desktop?.createShortcut({
      kind: "app",
      target: appId,
    });
    return created !== null && created !== undefined;
  }

  private createDesktopShortcut(input: SystemShortcutInput): boolean {
    const target = input.kind === "app" ? input.appId : input.path;
    if (typeof target !== "string" || target.trim() === "") {
      return false;
    }
    const created = this.desktop?.createShortcut({
      kind: input.kind,
      target,
      label: input.label,
    });
    return created !== null && created !== undefined;
  }

  private programManagerWindows(): ProgramManagerWindow[] {
    return Array.from(this.windows.values())
      .filter(
        (win) =>
          win.state.minimized && win.state.desktopId === this.activeDesktopId,
      )
      .map((win) => ({
        windowId: win.state.id,
        appId: win.state.appId,
        title: win.state.title,
        icon: win.def.icon,
      }));
  }

  /** Toggle the Windows 3.11 shell, hiding the taskbar and reflowing windows. */
  private applyProgramManagerMode(): void {
    if (!this.container) {
      return;
    }
    this.container.classList.toggle("wm-program-manager", this.programManager);
    if (this.taskbar) {
      this.taskbar.element.hidden = this.programManager;
    }
    this.desktop?.setProgramManagerEnabled(this.programManager);
    if (this.programManager) {
      this.startMenu?.close();
      this.windowMenu?.close();
      this.contextMenu?.close();
    }
    this.handleViewportResize();
    this.desktop?.refreshProgramManager();
  }

  private showDesktopMenu(x: number, y: number): void {
    if (!this.contextMenu || this.programManager) {
      return;
    }
    const items: ContextMenuItem[] = [
      { label: t("desktop.shortcut.new"), action: "new-shortcut" },
      { label: t("desktop.menu.arrange"), action: "arrange-shortcuts" },
    ];
    this.contextMenu.show(
      items,
      x,
      y,
      (action) => {
        if (action === "new-shortcut") {
          this.desktop?.openNewShortcutDialog();
        } else if (action === "arrange-shortcuts") {
          this.desktop?.arrangeShortcuts();
        }
      },
      {
        ariaLabel: t("desktop.menu.aria"),
        onFocusFallback: () => this.taskbar?.focusStart(),
      },
    );
  }

  private showShortcutMenu(shortcutId: string, x: number, y: number): void {
    if (!this.contextMenu) {
      return;
    }
    const items: ContextMenuItem[] = [
      { label: t("desktop.shortcut.open"), action: "shortcut-open" },
      { label: t("desktop.shortcut.rename"), action: "shortcut-rename" },
      { label: t("desktop.shortcut.delete"), action: "shortcut-delete" },
    ];
    this.contextMenu.show(
      items,
      x,
      y,
      (action) => {
        if (action === "shortcut-open") {
          this.desktop?.openShortcut(shortcutId);
        } else if (action === "shortcut-rename") {
          this.desktop?.renameShortcut(shortcutId);
        } else if (action === "shortcut-delete") {
          this.desktop?.deleteShortcut(shortcutId);
        }
      },
      {
        ariaLabel: t("desktop.shortcut.menu.aria"),
        onFocusFallback: () => this.taskbar?.focusStart(),
      },
    );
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
      CASCADE_START + (this.openSequence % CASCADE_MODULO) * CASCADE_STEP;
    this.openSequence += 1;
    if (area.w <= MOBILE_BREAKPOINT) {
      // Phones get a compact "almost full-screen" window with a small gap so
      // the desktop and the taskbar stay visible around it.
      const margin = Math.min(
        MOBILE_WINDOW_MARGIN,
        Math.floor(area.w / 2),
        Math.floor(area.h / 2),
      );
      return {
        x: margin,
        y: margin,
        w: Math.max(0, area.w - margin * 2),
        h: Math.max(0, area.h - margin * 2),
      };
    }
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
      if (
        win.state.minimized ||
        win.state.desktopId !== this.activeDesktopId ||
        id === excludeId
      ) {
        continue;
      }
      if (!top || win.state.z > top.state.z) {
        top = win;
      }
    }
    return top;
  }

  private syncTaskbar(): void {
    if (!this.taskbar) {
      return;
    }
    for (const win of this.windows.values()) {
      this.taskbar.removeWindow(win.state.id);
    }
    for (const win of this.windows.values()) {
      if (win.state.desktopId === this.activeDesktopId) {
        this.taskbar.addWindow(
          win.state.id,
          win.state.title,
          win.def.icon,
          win.state.appId,
        );
      }
    }
    this.taskbar.refreshDesktops?.();
    this.taskbar.setActive(this.focusedId);
  }

  private refreshDesktopChrome(): void {
    this.syncTaskbar();
    this.startMenu?.refreshDesktops?.();
    this.updateWindowViews();
  }

  /** Apply the active desktop's own colour, or fall back to the global one. */
  private applyDesktopWallpaper(): void {
    const element = this.desktop?.element;
    if (!element) {
      return;
    }
    const active = this.desktops.find(
      (desktop) => desktop.id === this.activeDesktopId,
    );
    const custom = active?.wallpaper;
    if (custom) {
      element.style.backgroundColor = custom;
    } else {
      element.style.removeProperty("background-color");
    }
    const meta = this.doc?.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (!meta) {
      return;
    }
    if (custom) {
      meta.content = custom;
    } else if (this.doc && this.win) {
      const fallback = this.win
        .getComputedStyle(this.doc.documentElement)
        .getPropertyValue("--color-desktop-bg")
        .trim();
      if (fallback) {
        meta.content = fallback;
      }
    }
  }

  private notifyDesktopsChanged(): void {
    kernelBus.emit(DESKTOPS_CHANGED_EVENT, {
      desktops: this.listDesktops(),
      activeDesktopId: this.activeDesktopId,
    });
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
    this.minimizeAllIds = null;
    this.taskbar?.setMinimizeAllActive(false);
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
    kernelBus.emit(WINDOW_CHANGE_EVENT);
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
