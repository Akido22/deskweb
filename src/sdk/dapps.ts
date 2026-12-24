/**
 * App SDK 1.1 additive surface for installable `.dapp` packages.
 *
 * Registering a sandbox app goes through the active DappRuntime (published by
 * the host after boot), so package validation, the per-profile registry,
 * permissions and the sandbox broker stay the single source of truth. None of
 * the v1 host-app APIs in `external.ts` are changed.
 */
import {
  DAPP_RPC_METHODS,
  getActiveDappRuntime,
  parseDappManifest,
  parseDappPackage,
  type DappManifest,
  type DappPackage,
  type DappPackageFormat,
  type DappPermission,
  type DappPermissionChange,
  type DappRpcMethod,
  type InstalledDapp,
} from "../dapps";

export type DappSdkErrorCode = "runtime-unavailable";

export class DappSdkError extends Error {
  readonly code: DappSdkErrorCode;

  constructor(code: DappSdkErrorCode, message: string) {
    super(`[sdk] ${message}`);
    this.name = "DappSdkError";
    this.code = code;
  }
}

function runtimeOrThrow() {
  const runtime = getActiveDappRuntime();
  if (!runtime) {
    throw new DappSdkError(
      "runtime-unavailable",
      "The .dapp runtime is not ready yet; call this after the host has booted.",
    );
  }
  return runtime;
}

/**
 * Install a parsed `.dapp` package, or update it when that id is already
 * installed. Updates require a strictly newer SemVer version.
 */
export async function loadSandboxApp(pkg: DappPackage): Promise<InstalledDapp> {
  const runtime = runtimeOrThrow();
  return runtime.registry.get(pkg.manifest.id)
    ? runtime.registry.update(pkg)
    : runtime.registry.install(pkg);
}

/**
 * Host-page queue consumer: installs packages registered through
 * `window.DeskWeb.registerPackage` or placed in `window.DeskWeb.packages`.
 * Invalid/duplicate packages are logged and skipped like v1 host app hooks.
 */
export async function installExternalDappPackages(
  scope: Window | undefined = typeof window === "undefined"
    ? undefined
    : window,
): Promise<number> {
  runtimeOrThrow();
  const queued = scope?.DeskWeb?.packages;
  if (!Array.isArray(queued)) {
    return 0;
  }
  const pending = queued.splice(0, queued.length);
  let installed = 0;
  for (const candidate of pending) {
    try {
      await loadSandboxApp(candidate as DappPackage);
      installed += 1;
    } catch (error) {
      console.warn(
        `[sdk] Ignoring invalid external .dapp package: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
  return installed;
}

/** Host-side permission operations for one installed sandbox app. */
export interface DappPermissionBridge {
  readonly appId: string;
  /** Pending manifest permissions (optionally a selected subset); never grants. */
  request(permissions?: readonly DappPermission[]): DappPermission[];
  pending(): DappPermission[];
  granted(): DappPermission[];
  isGranted(permission: DappPermission): boolean;
  /** Apply an explicit user approval; only manifest-requested rights work. */
  grant(permissions: readonly DappPermission[]): Promise<DappPermission[]>;
  deny(permissions: readonly DappPermission[]): Promise<void>;
  revoke(permission: DappPermission): Promise<boolean>;
  revokeAll(): Promise<number>;
  subscribe(listener: (change: DappPermissionChange) => void): () => void;
}

/**
 * Permission bridge for a bundled host module (for example a trusted
 * management UI). Returns null until the runtime and the app are available;
 * every call goes through the same DappPermissionManager as the sandbox RPC
 * broker.
 */
export function getDappPermissionBridge(
  appId: string,
): DappPermissionBridge | null {
  const runtime = getActiveDappRuntime();
  if (!runtime || !runtime.registry.get(appId)) {
    return null;
  }
  const permissions = runtime.permissions;
  return {
    appId,
    request: (selected) => permissions.request(appId, selected),
    pending: () => permissions.pending(appId),
    granted: () => permissions.getGranted(appId),
    isGranted: (permission) => permissions.isGranted(appId, permission),
    grant: (selected) => permissions.grant(appId, selected),
    deny: (selected) => permissions.deny(appId, selected),
    revoke: (permission) => permissions.revoke(appId, permission),
    revokeAll: () => permissions.revokeAll(appId),
    subscribe: (listener) =>
      permissions.subscribe((change) => {
        if (change.appId === appId) {
          listener(change);
        }
      }),
  };
}

/** Event delivered by the sandbox bootstrap to `window.deskweb.on()`. */
export interface DeskWebDappEvent {
  name: string;
  payload: unknown;
}

/**
 * Type of `window.deskweb` inside a sandboxed `.dapp` iframe. The object is
 * installed by the host bootstrap; it is not present on the normal host page.
 */
export interface DeskWebDappBridge {
  readonly appId: string;
  readonly protocolVersion: number;
  readonly methods: readonly DappRpcMethod[];
  request<T = unknown>(method: DappRpcMethod, params?: unknown): Promise<T>;
  on(listener: (event: DeskWebDappEvent) => void): () => void;
}

declare global {
  interface Window {
    deskweb?: DeskWebDappBridge;
  }
}

export {
  DAPP_RPC_METHODS,
  parseDappManifest,
  parseDappPackage,
  type DappManifest,
  type DappPackage,
  type DappPackageFormat,
  type DappPermission,
  type DappRpcMethod,
  type InstalledDapp,
};
