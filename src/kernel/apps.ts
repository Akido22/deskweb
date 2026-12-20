import type { Shell } from "../shell/shell";
import type { Vfs } from "../vfs";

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

export interface AppContext {
  vfs: Vfs;
  shell: Shell;
  apps: AppRegistry;
  window: WindowHandle;
}

export interface AppInstance {
  root: HTMLElement;
  dispose?(): void;
  onFocus?(): void;
  onBlur?(): void;
  /** Optional launch arguments (or a later singleton open) handler. */
  onArgs?(args: unknown): void;
}

export interface AppDefinition {
  id: string;
  title: string;
  icon: string;
  defaultSize: AppSize;
  minSize?: AppSize;
  resizable?: boolean;
  singleton?: boolean;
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
