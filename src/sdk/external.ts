/**
 * Registry for applications that are not built into DeskWeb.
 *
 * External applications are collected separately from `registerBuiltinApps`
 * and installed after the built-ins, just before the WM mounts. The host page
 * can supply them through `window.DeskWeb.registerApp` (available before the
 * module boot script runs), or a bundled module can call
 * `registerExternalApp` directly.
 */
import type { AppDefinition, AppRegistry } from "../kernel/apps";
import type { DappPackage } from "../dapps";
import { defineApp } from "./define";
import { SDK_VERSION } from "./version";

/**
 * Host-page registration hook published as `window.DeskWeb`.
 *
 * Stable since SDK 1.0: the `apps` queue, `registerApp` and the `version`
 * field. Host pages may call `registerApp` before the DeskWeb module boots.
 */
export interface DeskWebGlobal {
  /** Definitions queued before the host consumes them at boot. */
  apps?: unknown[];
  registerApp?(definition: AppDefinition): AppDefinition;
  /** `.dapp` packages queued before the sandbox runtime is ready (SDK 1.1). */
  packages?: unknown[];
  registerPackage?(pkg: DappPackage): DappPackage;
  /** SDK contract version published by DeskWeb, e.g. `"1.1.0"`. */
  version?: string;
}

declare global {
  interface Window {
    DeskWeb?: DeskWebGlobal;
  }
}

const externalApps = new Map<string, AppDefinition>();

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Create the global registration hook if the host page has not done so.
 * Calling it more than once is safe and preserves already queued apps.
 */
export function ensureDeskWebGlobal(scope: Window | undefined): void {
  if (!scope) {
    return;
  }
  const api = (scope.DeskWeb ??= {});
  if (!Array.isArray(api.apps)) {
    api.apps = [];
  }
  api.version = SDK_VERSION;
  if (typeof api.registerApp !== "function") {
    api.registerApp = (definition: AppDefinition): AppDefinition => {
      api.apps?.push(definition);
      return definition;
    };
  }
  if (!Array.isArray(api.packages)) {
    api.packages = [];
  }
  if (typeof api.registerPackage !== "function") {
    api.registerPackage = (pkg: DappPackage): DappPackage => {
      api.packages?.push(pkg);
      return pkg;
    };
  }
}

/** Register an external app from a bundled module. */
export function registerExternalApp(definition: AppDefinition): AppDefinition {
  const app = defineApp(definition);
  if (externalApps.has(app.id)) {
    throw new Error(`[sdk] External app "${app.id}" is already registered`);
  }
  externalApps.set(app.id, app);
  return app;
}

/** Snapshot of external apps registered through the SDK. */
export function listExternalApps(): AppDefinition[] {
  return Array.from(externalApps.values());
}

/** Forget all registered external apps (useful for tests and host reloads). */
export function clearExternalApps(): void {
  externalApps.clear();
}

/**
 * Move queued host definitions into the external registry and add every
 * external app to the runtime registry. Built-in ids win on conflict.
 */
export function installExternalApps(
  apps: AppRegistry,
  scope: Window | undefined = typeof window === "undefined"
    ? undefined
    : window,
): number {
  const queued = scope?.DeskWeb?.apps;
  if (Array.isArray(queued)) {
    const pending = queued.splice(0, queued.length);
    for (const candidate of pending) {
      try {
        const app = defineApp(candidate as AppDefinition);
        if (externalApps.has(app.id)) {
          console.warn(
            `[sdk] Ignoring duplicate external app "${app.id}" from the host queue.`,
          );
          continue;
        }
        externalApps.set(app.id, app);
      } catch (error) {
        console.warn(
          `[sdk] Ignoring invalid external app from the host queue: ${describeError(error)}`,
        );
      }
    }
  }

  let installed = 0;
  for (const app of externalApps.values()) {
    if (apps.get(app.id)) {
      console.warn(
        `[sdk] External app "${app.id}" conflicts with an existing application and was skipped.`,
      );
      continue;
    }
    apps.register(app);
    installed += 1;
  }
  return installed;
}
