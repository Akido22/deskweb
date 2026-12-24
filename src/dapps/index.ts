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
