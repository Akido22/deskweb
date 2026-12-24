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
