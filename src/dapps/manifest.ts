/**
 * .dapp package manifest: the untrusted, declarative description of an
 * installable DeskWeb application. Nothing in this module executes package
 * code or grants requested permissions.
 */

export const DAPP_PERMISSIONS = [
  "vfs.read",
  "vfs.write",
  "dialogs",
  "storage",
  "clipboard",
  "notifications",
  "network",
] as const;

export type DappPermission = (typeof DAPP_PERMISSIONS)[number];

/** Hard limits applied while parsing packages. Keep in sync with DAPP_FORMAT.md. */
export const DAPP_LIMITS = {
  packageBytes: 2 * 1024 * 1024,
  manifestBytes: 64 * 1024,
  payloadFiles: 128,
  fileBytes: 1024 * 1024,
  unpackedBytes: 4 * 1024 * 1024,
  pathChars: 128,
  pathSegments: 8,
  permissionCount: 16,
  idChars: 64,
  versionChars: 64,
  iconChars: 64,
  titleChars: 80,
} as const;

export type DappPackageErrorCode =
  | "invalid-input"
  | "invalid-json"
  | "invalid-manifest"
  | "invalid-id"
  | "invalid-version"
  | "invalid-icon"
  | "invalid-title"
  | "invalid-permissions"
  | "invalid-entry"
  | "invalid-path"
  | "invalid-files"
  | "limit-exceeded"
  | "invalid-archive"
  | "unsupported-compression"
  | "wrong-schema"
  | "duplicate-file"
  | "missing-manifest"
  | "missing-entry"
  | "checksum-mismatch";

/** A user-safe, machine-readable rejection of an invalid .dapp package. */
export class DappPackageError extends Error {
  readonly code: DappPackageErrorCode;

  constructor(code: DappPackageErrorCode, message: string) {
    super(`[dapp] ${message}`);
    this.name = "DappPackageError";
    this.code = code;
  }
}

export interface DappManifest {
  /** Lowercase application id, matching the existing AppDefinition id format. */
  id: string;
  /** Strict Semantic Versioning 2.0.0 without a leading "v". */
  version: string;
  /** Short text/emoji icon. URL and data schemes are deliberately rejected. */
  icon: string;
  /** Permissions requested by the app. A request is never an approval. */
  permissions: DappPermission[];
  /** Safe relative POSIX path to an entry file inside the same package. */
  entry: string;
  /** Optional human-readable name; the catalog falls back to the id. */
  title?: string;
}

export const DAPP_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/;
const SEMVER_PATTERN =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
const SAFE_PATH_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const URL_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const MANIFEST_FIELDS = new Set([
  "id",
  "version",
  "icon",
  "permissions",
  "entry",
  "title",
]);

function fail(code: DappPackageErrorCode, message: string): never {
  throw new DappPackageError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function isDappPermission(value: unknown): value is DappPermission {
  return (
    typeof value === "string" &&
    (DAPP_PERMISSIONS as readonly string[]).includes(value)
  );
}

/** True for a lowercase app id within the manifest length limit. */
export function isValidDappId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= DAPP_LIMITS.idChars &&
    DAPP_ID_PATTERN.test(value)
  );
}

/** True for a strict SemVer 2.0.0 version within the manifest length limit. */
export function isValidDappVersion(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= DAPP_LIMITS.versionChars &&
    SEMVER_PATTERN.test(value)
  );
}

/**
 * Safe package-relative POSIX path: no leading/trailing slash, no backslash,
 * drive letter, dot segment, empty segment or control character. ZIP directory
 * entries are handled separately by stripping their final slash.
 */
export function isSafeDappPath(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > DAPP_LIMITS.pathChars
  ) {
    return false;
  }
  const segments = value.split("/");
  if (segments.length > DAPP_LIMITS.pathSegments) {
    return false;
  }
  return segments.every(
    (segment) =>
      segment.length > 0 &&
      segment.length <= 64 &&
      !segment.endsWith(".") &&
      SAFE_PATH_SEGMENT.test(segment),
  );
}

function normalizePermissions(value: unknown): DappPermission[] {
  if (!Array.isArray(value)) {
    fail("invalid-permissions", "permissions must be an array");
  }
  if (value.length > DAPP_LIMITS.permissionCount) {
    fail(
      "limit-exceeded",
      `permissions must contain at most ${DAPP_LIMITS.permissionCount} entries`,
    );
  }
  const seen = new Set<string>();
  const permissions: DappPermission[] = [];
  for (const permission of value) {
    if (!isDappPermission(permission)) {
      fail(
        "invalid-permissions",
        `permission "${String(permission)}" is not in the whitelist`,
      );
    }
    if (seen.has(permission)) {
      fail(
        "invalid-permissions",
        `permission "${permission}" is listed more than once`,
      );
    }
    seen.add(permission);
    permissions.push(permission);
  }
  return permissions;
}

function normalizeIcon(value: unknown): string {
  if (typeof value !== "string") {
    fail("invalid-icon", "icon must be a string");
  }
  const icon = value.trim();
  if (
    icon.length === 0 ||
    icon.length > DAPP_LIMITS.iconChars ||
    hasControlCharacter(icon) ||
    URL_SCHEME.test(icon)
  ) {
    fail(
      "invalid-icon",
      "icon must be a short text/emoji symbol without control characters or URL schemes",
    );
  }
  return icon;
}

function normalizeTitle(value: unknown): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    fail("invalid-title", "title must be a string when present");
  }
  const title = value.trim();
  if (
    title.length === 0 ||
    title.length > DAPP_LIMITS.titleChars ||
    hasControlCharacter(title)
  ) {
    fail(
      "invalid-title",
      `title must contain 1–${DAPP_LIMITS.titleChars} printable characters`,
    );
  }
  return title;
}

/** Validate untrusted manifest data and return a defensive, normalized copy. */
export function parseDappManifest(value: unknown): DappManifest {
  if (!isRecord(value)) {
    fail("invalid-manifest", "manifest must be a JSON object");
  }
  for (const key of Object.keys(value)) {
    if (!MANIFEST_FIELDS.has(key)) {
      fail("invalid-manifest", `unknown manifest field "${key}"`);
    }
  }
  if (!isValidDappId(value["id"])) {
    fail(
      "invalid-id",
      `invalid id "${String(value["id"])}": use lowercase letters, digits, dots, dashes or underscores (max ${DAPP_LIMITS.idChars})`,
    );
  }
  if (!isValidDappVersion(value["version"])) {
    fail(
      "invalid-version",
      `invalid version "${String(value["version"])}": expected strict SemVer (for example 1.2.0)`,
    );
  }
  const icon = normalizeIcon(value["icon"]);
  const permissions = normalizePermissions(value["permissions"]);
  if (!isSafeDappPath(value["entry"])) {
    fail(
      "invalid-entry",
      `unsafe entry path "${String(value["entry"])}": expected a relative POSIX path without dot segments`,
    );
  }
  const title = normalizeTitle(value["title"]);
  const manifest: DappManifest = {
    id: value["id"],
    version: value["version"],
    icon,
    permissions,
    entry: value["entry"],
  };
  if (title !== undefined) {
    manifest.title = title;
  }
  return manifest;
}
