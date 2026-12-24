/** Internal entry point for the 1.1 .dapp package format. */
export {
  DAPP_ID_PATTERN,
  DAPP_LIMITS,
  DAPP_PERMISSIONS,
  DappPackageError,
  isDappPermission,
  isSafeDappPath,
  isValidDappId,
  isValidDappVersion,
  parseDappManifest,
  type DappManifest,
  type DappPackageErrorCode,
  type DappPermission,
} from "./manifest";
export {
  parseDappPackage,
  type DappPackage,
  type DappPackageFormat,
} from "./package";
export { compareDappVersions } from "./semver";
export {
  DAPP_APPS_STORE,
  DAPP_DB_VERSION,
  DAPP_FILES_STORE,
  DAPP_PERMISSIONS_STORE,
  DAPP_STORAGE_STORE,
  openDappDatabase,
} from "./db";
export {
  DAPP_STORAGE_MAX_KEYS,
  DAPP_STORAGE_NAMESPACE_PREFIX,
  DAPP_STORAGE_VERSION,
  DappStorageError,
  dappStorageNamespace,
  type DappStorage,
  type DappStorageErrorCode,
  type DappStorageMigration,
} from "./app-storage";
export {
  DappRegistry,
  DappRegistryError,
  type DappRegistryErrorCode,
  type DappRegistryListener,
  type DappRegistryOptions,
  type InstalledDapp,
} from "./registry";
export {
  DAPP_PERMISSION_RECORD_VERSION,
  DappPermissionError,
  DappPermissionManager,
  type DappPermissionChange,
  type DappPermissionChangeReason,
  type DappPermissionErrorCode,
  type DappPermissionListener,
} from "./permissions";
export {
  guardClipboard,
  guardDappServices,
  guardDialogs,
  guardNetwork,
  guardNotifications,
  guardStorage,
  guardVfs,
  type DappClipboard,
  type DappGuardedServices,
  type DappHostServices,
  type DappNetwork,
  type DappNotifications,
} from "./service-guards";
export {
  DAPP_RPC_EVENT_QUEUE_LIMIT,
  DAPP_RPC_MAX_NETWORK_BODY_BYTES,
  DAPP_RPC_METHODS,
  DAPP_RPC_PROTOCOL,
  DAPP_RPC_VERSION,
  DappRpcError,
  DappSandboxBroker,
  buildDappBootstrap,
  createDappRpcDispatcher,
  type DappBootstrapOptions,
  type DappRpcDispatcher,
  type DappRpcDispatcherOptions,
  type DappRpcErrorCode,
  type DappRpcMethod,
  type DappRpcResponse,
  type DappRpcWireError,
  type DappSandboxBrokerOptions,
} from "./sandbox-broker";
export {
  DAPP_SANDBOX_CSP,
  buildDappSandboxDocument,
  type DappSandboxDocumentOptions,
} from "./sandbox-document";
export { DappRuntime, type DappRuntimeOpenOptions } from "./sandbox";
export {
  clearActiveDappRuntime,
  getActiveDappRuntime,
  getDappRuntimeState,
  setActiveDappRuntime,
  setDappRuntimeUnavailable,
  subscribeDappRuntime,
  type DappRuntimeState,
} from "./runtime-instance";
