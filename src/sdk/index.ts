/**
 * DeskWeb App SDK v1.1 — the public entry point for applications that live
 * outside the built-in `src/apps` collection.
 *
 * Use `defineApp` to validate a definition, `registerExternalApp` for bundled
 * modules, or `window.DeskWeb.registerApp` from a host-page script loaded
 * before DeskWeb finishes booting. See `docs/APP_SDK.md` for the v1 contract
 * and a full template.
 *
 * Stability: everything exported from this module is part of the stable v1
 * contract unless it is explicitly marked `@experimental`. `AppContext.system`
 * (the system-app API) is experimental. Additive changes are allowed in 1.x;
 * breaking changes require a new SDK major version. The contract is guarded by
 * `tests/sdk-contract.test.ts`.
 */
export type {
  AppContext,
  AppDefinition,
  AppInstance,
  AppRegistry,
  AppSize,
  SystemApi,
  SystemWindow,
  WindowHandle,
} from "../kernel/apps";
export type {
  AlertDialogOptions,
  AppDialogs,
  AppSettingsService,
  AppStorage,
  ConfirmDialogOptions,
  DialogPresentation,
  FileDialogOptions,
  PromptDialogOptions,
} from "../kernel/services";
export type { EventBus } from "../kernel/bus";
export type { DeskwebSettings } from "../settings/store";
export type { Vfs } from "../vfs";
export type { Shell } from "../shell/shell";
export type { DesktopRecord } from "../wm/desktops";
export { defineApp } from "./define";
export type { DeskWebGlobal } from "./external";
export {
  clearExternalApps,
  ensureDeskWebGlobal,
  installExternalApps,
  listExternalApps,
  registerExternalApp,
} from "./external";
export { SDK_MAJOR_VERSION, SDK_VERSION } from "./version";
export {
  DAPP_RPC_METHODS,
  DappSdkError,
  getDappPermissionBridge,
  installExternalDappPackages,
  loadSandboxApp,
  parseDappManifest,
  parseDappPackage,
  type DappManifest,
  type DappPackage,
  type DappPackageFormat,
  type DappPermission,
  type DappPermissionBridge,
  type DappRpcMethod,
  type DappSdkErrorCode,
  type DeskWebDappBridge,
  type DeskWebDappEvent,
  type InstalledDapp,
} from "./dapps";
