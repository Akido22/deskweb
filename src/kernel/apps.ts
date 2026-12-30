import type { Shell } from "../shell/shell";
import type { Vfs } from "../vfs";
import type { EventBus } from "./bus";
import type { AppDialogs, AppSettingsService, AppStorage } from "./services";
import type { DesktopRecord } from "../wm/desktops";

export interface AppSize {
  w: number;
  h: number;
}

export interface WindowHandle {
  id: string;
  setTitle(title: string): void;
  close(): void;
  minimize(): void;
  maximize(): void;
  restore(): void;
  focus(): void;
  getSize(): { w: number; h: number };
}

/**
 * Read-only snapshot of a window exposed through the system API.
 * @experimental Part of the experimental system-app surface, not frozen in
 * SDK 1.0.
 */
export interface SystemWindow {
  id: string;
  appId: string;
  title: string;
  minimized: boolean;
  maximized: boolean;
  focused: boolean;
}

/** Input for creating a desktop shortcut through the experimental system API. */
export interface SystemShortcutInput {
  kind: "app" | "file";
  appId?: string;
  path?: string;
  label?: string;
}

/**
 * Minimal window-manager surface for system applications such as Task Manager.
 * Applications must not inspect the DOM to discover or close other windows.
 * @experimental System-app API: may change in a minor SDK release.
 */
export interface SystemApi {
  listWindows(): SystemWindow[];
  closeWindow(windowId: string): void;
  listDesktops?(): DesktopRecord[];
  getActiveDesktopId?(): string;
  switchDesktop?(desktopId: string): boolean;
  createDesktop?(name?: string): DesktopRecord | null;
  renameDesktop?(desktopId: string, name: string): boolean;
  /** Set an own desktop colour, or pass null to inherit the global wallpaper. */
  setDesktopWallpaper?(desktopId: string, wallpaper: string | null): boolean;
  deleteDesktop?(desktopId: string): boolean;
  /** Add an application or file shortcut to the active desktop. */
  createDesktopShortcut?(input: SystemShortcutInput): boolean;
}

export interface AppContext {
  /** Stable in SDK 1.0 for file access through the documented VFS methods. */
  vfs: Vfs;
  /** Stable in SDK 1.0 for running shell commands programmatically. */
  shell: Shell;
  apps: AppRegistry;
  window: WindowHandle;
  /** JSON storage scoped to this application's namespace. */
  storage: AppStorage;
  /** Shared settings: read, update, subscribe and host-level resets. */
  settings: AppSettingsService;
  /** Promise-based modal dialogs owned by the host. */
  dialogs: AppDialogs;
  /** Process-wide event bus used for app/system events. */
  bus: EventBus;
  /**
   * Optional for backwards compatibility with test stubs and older hosts.
   * @experimental System-app API; not part of the frozen SDK 1.0 contract.
   */
  system?: SystemApi;
}

export interface AppInstance {
  root: HTMLElement;
  dispose?(): void;
  onFocus?(): void;
  onBlur?(): void;
  /** Optional launch arguments (or a later singleton open) handler. */
  onArgs?(args: unknown): void;
  /** Re-label the app's own UI after a live language change. */
  onLanguageChange?(): void;
}

export interface AppDefinition {
  id: string;
  title: string;
  icon: string;
  defaultSize: AppSize;
  minSize?: AppSize;
  resizable?: boolean;
  singleton?: boolean;
  /**
   * Optional complete key prefix for `AppContext.storage`. Defaults to
   * `deskweb.app.<id>.`; set it to keep an existing key layout.
   */
  storageNamespace?: string;
  create(ctx: AppContext): AppInstance;
}

export interface AppRegistry {
  register(def: AppDefinition): void;
  get(appId: string): AppDefinition | undefined;
  list(): AppDefinition[];
}

/** In-memory application definition registry used by shell, boot and WM. */
export class AppRegistryImpl implements AppRegistry {
  private readonly definitions = new Map<string, AppDefinition>();

  register(def: AppDefinition): void {
    this.definitions.set(def.id, def);
  }

  get(appId: string): AppDefinition | undefined {
    return this.definitions.get(appId);
  }

  list(): AppDefinition[] {
    return Array.from(this.definitions.values());
  }
}
