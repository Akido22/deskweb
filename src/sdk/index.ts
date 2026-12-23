/**
 * DeskWeb App SDK — the public entry point for applications that live
 * outside the built-in `src/apps` collection.
 *
 * Use `defineApp` to validate a definition, `registerExternalApp` for bundled
 * modules, or `window.DeskWeb.registerApp` from a host-page script loaded
 * before DeskWeb finishes booting. See `docs/APP_SDK.md` for a full template.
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
  PromptDialogOptions,
} from "../kernel/services";
export { defineApp } from "./define";
export type { DeskWebGlobal } from "./external";
export {
  clearExternalApps,
  ensureDeskWebGlobal,
  installExternalApps,
  listExternalApps,
  registerExternalApp,
} from "./external";
