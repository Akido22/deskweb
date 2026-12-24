/**
 * Sandboxed .dapp application host.
 *
 * Each installed, enabled package is exposed as a normal AppDefinition whose
 * window contains an opaque-origin iframe. The iframe has no host DOM or
 * storage access; its only host interface is the validated postMessage broker.
 */
import type {
  AppContext,
  AppDefinition,
  AppInstance,
  AppRegistry,
} from "../kernel/apps";
import { createAppServices } from "../kernel/services";
import type { Vfs } from "../vfs";
import { DappPermissionManager } from "./permissions";
import { DappRegistry, type InstalledDapp } from "./registry";
import {
  DappSandboxBroker,
  buildDappBootstrap,
  createDappRpcDispatcher,
} from "./sandbox-broker";
import { buildDappSandboxDocument } from "./sandbox-document";
import {
  guardDappServices,
  type DappClipboard,
  type DappHostServices,
  type DappNetwork,
} from "./service-guards";

const DEFAULT_DAPP_SIZE = { w: 600, h: 420 };
const DEFAULT_DAPP_MIN_SIZE = { w: 320, h: 200 };
const entryDecoder = new TextDecoder("utf-8", { fatal: true });

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function browserClipboard(win: Window): DappClipboard {
  const clipboard = (
    win.navigator as Navigator & { clipboard?: Partial<Clipboard> }
  ).clipboard;
  return {
    async readText() {
      if (!clipboard || typeof clipboard.readText !== "function") {
        throw new Error("Clipboard API is unavailable");
      }
      return clipboard.readText();
    },
    async writeText(text) {
      if (!clipboard || typeof clipboard.writeText !== "function") {
        throw new Error("Clipboard API is unavailable");
      }
      await clipboard.writeText(text);
    },
  };
}

function browserNetwork(win: Window): DappNetwork {
  return {
    async fetch(input, init) {
      const fetcher = win.fetch ?? globalThis.fetch;
      if (typeof fetcher !== "function") {
        throw new Error("Fetch API is unavailable");
      }
      return fetcher.call(win, input, init);
    },
  };
}

interface SandboxedAppSessionOptions {
  appId: string;
  registry: DappRegistry;
  permissions: DappPermissionManager;
  vfs: Vfs;
  doc: Document;
  win: Window;
  notify?: (message: string) => void;
}

/**
 * One mounted sandbox window: owns its broker, iframe and event lifecycle.
 * Package loading is asynchronous; the window shows a status until ready.
 */
class SandboxedAppSession {
  readonly root: HTMLDivElement;
  private readonly iframe: HTMLIFrameElement;
  private readonly broker: DappSandboxBroker;
  private readonly doc: Document;
  private disposed = false;

  constructor(private readonly options: SandboxedAppSessionOptions) {
    const { appId, doc, win, registry, permissions, vfs, notify } = options;
    this.doc = doc;
    this.root = doc.createElement("div");
    this.root.className = "app-root app-dapp-sandbox";
    this.root.dataset["dappId"] = appId;

    const status = doc.createElement("p");
    status.className = "dapp-sandbox-status";
    status.setAttribute("role", "status");
    status.textContent = "Starting application…";
    this.root.append(status);

    this.iframe = doc.createElement("iframe");
    this.iframe.className = "dapp-sandbox-frame";
    this.iframe.title = `${registry.get(appId)?.manifest.title ?? appId} (sandbox)`;
    this.iframe.setAttribute("sandbox", "allow-scripts");
    this.iframe.setAttribute("referrerpolicy", "no-referrer");
    this.iframe.hidden = true;
    this.iframe.src = "about:blank";

    const rawDialogs = createAppServices(appId, {
      document: doc,
      storage: null,
      vfs,
    }).dialogs;
    const host: DappHostServices = {
      vfs,
      storage: registry.storage(appId),
      dialogs: rawDialogs,
      clipboard: browserClipboard(win),
      notifications: { show: (message) => notify?.(message) },
      network: browserNetwork(win),
    };
    const services = guardDappServices(permissions, appId, host);
    const dispatcher = createDappRpcDispatcher({ appId, services });
    this.broker = new DappSandboxBroker({
      appId,
      dispatcher,
      target: () => this.iframe.contentWindow,
    });
  }

  mount(): HTMLElement {
    this.options.win.addEventListener("message", this.broker.handleMessage);
    void this.load();
    return this.root;
  }

  sendEvent(name: string, payload?: unknown): void {
    this.broker.sendEvent(name, payload);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.options.win.removeEventListener("message", this.broker.handleMessage);
    this.broker.dispose();
    this.iframe.removeAttribute("srcdoc");
    this.iframe.src = "about:blank";
    this.iframe.remove();
    this.root.replaceChildren();
  }

  private async load(): Promise<void> {
    try {
      const { appId, registry } = this.options;
      const installed = registry.get(appId);
      if (!installed?.enabled) {
        throw new Error("Application was disabled or uninstalled");
      }
      const pkg = await registry.getPackage(appId);
      if (!pkg) {
        throw new Error("Application package is missing");
      }
      const entryBytes = pkg.files.get(pkg.manifest.entry);
      if (!entryBytes) {
        throw new Error("Application entry file is missing");
      }
      let entryHtml: string;
      try {
        entryHtml = entryDecoder.decode(entryBytes);
      } catch {
        throw new Error("Application entry is not valid UTF-8");
      }
      if (this.disposed) {
        return;
      }
      if (!registry.get(appId)?.enabled) {
        throw new Error("Application was disabled or uninstalled");
      }
      const hostOrigin = this.options.win.location.origin;
      const bootstrap = buildDappBootstrap({
        appId,
        hostOrigin: hostOrigin && hostOrigin !== "null" ? hostOrigin : "*",
      });
      const sandboxDocument = buildDappSandboxDocument({
        appId,
        entryPath: pkg.manifest.entry,
        entryHtml,
        files: pkg.files,
        bootstrap,
      });
      if (this.disposed) {
        return;
      }
      this.iframe.srcdoc = sandboxDocument;
      this.iframe.hidden = false;
      this.root.replaceChildren(this.iframe);
    } catch (error) {
      if (this.disposed) {
        return;
      }
      console.warn(
        `[dapp-sandbox] Could not start application: ${describeError(error)}`,
      );
      const status = this.doc.createElement("p");
      status.className = "dapp-sandbox-status dapp-sandbox-error";
      status.setAttribute("role", "alert");
      status.textContent = `Could not start application: ${describeError(error)}`;
      this.root.replaceChildren(status);
    }
  }
}

export interface DappRuntimeOpenOptions {
  apps: AppRegistry;
  vfs: Vfs;
  document?: Document;
  window?: Window;
  /** Receives granted `notifications.show` calls (e.g. WM toast). */
  notify?: (message: string) => void;
  /** Called after sandbox AppDefinitions are registered/updated. */
  onAppsChanged?: () => void;
  profileId?: string;
  dbName?: string;
}

/**
 * Connects installed .dapp packages to the runtime AppRegistry. It owns the
 * profile registry and permission manager; dispose it with the page.
 */
export class DappRuntime {
  readonly registry: DappRegistry;
  readonly permissions: DappPermissionManager;
  private readonly apps: AppRegistry;
  private readonly vfs: Vfs;
  private readonly doc: Document;
  private readonly win: Window;
  private readonly notify?: (message: string) => void;
  private readonly onAppsChanged?: () => void;
  private readonly registeredIds = new Set<string>();
  private readonly conflicts = new Set<string>();
  private readonly sessions = new Map<string, Set<SandboxedAppSession>>();
  private readonly unsubscribeRegistry: () => void;
  private disposed = false;

  private constructor(
    options: DappRuntimeOpenOptions,
    registry: DappRegistry,
    permissions: DappPermissionManager,
  ) {
    this.apps = options.apps;
    this.vfs = options.vfs;
    this.doc = options.document ?? document;
    this.win = options.window ?? window;
    this.notify = options.notify;
    this.onAppsChanged = options.onAppsChanged;
    this.registry = registry;
    this.permissions = permissions;
    this.unsubscribeRegistry = registry.subscribe(() => {
      this.syncDefinitions();
    });
    this.syncDefinitions();
  }

  static async open(options: DappRuntimeOpenOptions): Promise<DappRuntime> {
    const registry = await DappRegistry.create({
      profileId: options.profileId,
      dbName: options.dbName,
    });
    let permissions: DappPermissionManager;
    try {
      permissions = await DappPermissionManager.create(registry);
    } catch (error) {
      registry.dispose();
      throw error;
    }
    return new DappRuntime(options, registry, permissions);
  }

  /** Re-read the registry and (re)register enabled sandbox definitions. */
  syncDefinitions(): void {
    if (this.disposed) {
      return;
    }
    for (const installed of this.registry.list()) {
      if (!installed.enabled) {
        continue;
      }
      if (this.conflicts.has(installed.id)) {
        continue;
      }
      const existing = this.apps.get(installed.id);
      if (existing && !this.registeredIds.has(installed.id)) {
        this.conflicts.add(installed.id);
        console.warn(
          `[dapp-sandbox] Application "${installed.id}" conflicts with an existing host application and was not sandbox-registered.`,
        );
        continue;
      }
      this.registeredIds.add(installed.id);
      this.apps.register(this.definitionFor(installed));
    }
    this.onAppsChanged?.();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.unsubscribeRegistry();
    for (const group of this.sessions.values()) {
      for (const session of group) {
        session.dispose();
      }
    }
    this.sessions.clear();
    this.permissions.dispose();
    this.registry.dispose();
  }

  private definitionFor(installed: InstalledDapp): AppDefinition {
    return {
      id: installed.id,
      title: installed.manifest.title ?? installed.id,
      icon: installed.manifest.icon,
      defaultSize: { ...DEFAULT_DAPP_SIZE },
      minSize: { ...DEFAULT_DAPP_MIN_SIZE },
      resizable: true,
      singleton: true,
      create: (ctx) => this.createInstance(installed.id, ctx),
    };
  }

  private createInstance(appId: string, _ctx: AppContext): AppInstance {
    if (this.disposed) {
      return { root: this.unavailableRoot("The .dapp runtime is closed.") };
    }
    const installed = this.registry.get(appId);
    if (!installed?.enabled) {
      return {
        root: this.unavailableRoot(
          "This application is disabled or no longer installed.",
        ),
      };
    }
    let session: SandboxedAppSession;
    try {
      session = new SandboxedAppSession({
        appId,
        registry: this.registry,
        permissions: this.permissions,
        vfs: this.vfs,
        doc: this.doc,
        win: this.win,
        notify: this.notify,
      });
    } catch (error) {
      return {
        root: this.unavailableRoot(
          `This application could not be prepared: ${describeError(error)}`,
        ),
      };
    }
    let group = this.sessions.get(appId);
    if (!group) {
      group = new Set<SandboxedAppSession>();
      this.sessions.set(appId, group);
    }
    group.add(session);
    const root = session.mount();
    return {
      root,
      dispose: () => {
        group.delete(session);
        if (group.size === 0) {
          this.sessions.delete(appId);
        }
        session.dispose();
      },
      onArgs: (args) => session.sendEvent("args", args),
      onFocus: () => session.sendEvent("focus"),
      onBlur: () => session.sendEvent("blur"),
      onLanguageChange: () =>
        session.sendEvent("language", {
          language: this.doc.documentElement.lang || "en",
        }),
    };
  }

  private unavailableRoot(message: string): HTMLElement {
    const root = this.doc.createElement("div");
    root.className = "app-root app-dapp-sandbox";
    const status = this.doc.createElement("p");
    status.className = "dapp-sandbox-status dapp-sandbox-error";
    status.setAttribute("role", "alert");
    status.textContent = message;
    root.append(status);
    return root;
  }
}
