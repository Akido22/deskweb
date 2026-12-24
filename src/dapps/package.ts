/**
 * Parser for the two supported .dapp containers: a single JSON document and a
 * small ZIP archive. Both are decoded as data only; no package code is run.
 */
import {
  DAPP_LIMITS,
  DappPackageError,
  isSafeDappPath,
  parseDappManifest,
  type DappManifest,
} from "./manifest";
import { readDappZip } from "./zip";

export type DappPackageFormat = "json" | "zip";

export interface DappPackage {
  format: DappPackageFormat;
  manifest: DappManifest;
  /** Payload files keyed by package-relative path (manifest.json excluded). */
  files: ReadonlyMap<string, Uint8Array>;
}

const encoder = new TextEncoder();
const strictDecoder = new TextDecoder("utf-8", { fatal: true });
const JSON_ROOT_FIELDS = new Set(["schema", "version", "manifest", "files"]);
const BASE64_PATTERN =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const MANIFEST_NAME = "manifest.json";

function fail(
  code:
    | "invalid-input"
    | "invalid-json"
    | "invalid-files"
    | "invalid-path"
    | "limit-exceeded"
    | "unsupported-compression"
    | "wrong-schema"
    | "missing-manifest"
    | "missing-entry",
  message: string,
): never {
  throw new DappPackageError(code, message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function packageBytes(input: string | ArrayBuffer | Uint8Array): Uint8Array {
  if (typeof input === "string") {
    if (input.length > DAPP_LIMITS.packageBytes) {
      fail(
        "limit-exceeded",
        `package exceeds ${DAPP_LIMITS.packageBytes} bytes`,
      );
    }
    const text = input.startsWith("\ufeff") ? input.slice(1) : input;
    const bytes = encoder.encode(text);
    if (bytes.byteLength > DAPP_LIMITS.packageBytes) {
      fail(
        "limit-exceeded",
        `package exceeds ${DAPP_LIMITS.packageBytes} bytes`,
      );
    }
    return bytes;
  }
  let bytes: Uint8Array;
  if (input instanceof Uint8Array) {
    bytes = input;
  } else if (
    input instanceof ArrayBuffer ||
    Object.prototype.toString.call(input) === "[object ArrayBuffer]"
  ) {
    // Cross-realm ArrayBuffers (iframes, tests) fail instanceof in jsdom.
    bytes = new Uint8Array(input);
  } else {
    fail(
      "invalid-input",
      "package input must be a JSON string, ArrayBuffer or Uint8Array",
    );
  }
  if (bytes.byteLength > DAPP_LIMITS.packageBytes) {
    fail("limit-exceeded", `package exceeds ${DAPP_LIMITS.packageBytes} bytes`);
  }
  return bytes;
}

function decodeUtf8(bytes: Uint8Array, label: string): string {
  try {
    const text = strictDecoder.decode(bytes);
    return text.startsWith("\ufeff") ? text.slice(1) : text;
  } catch {
    fail("invalid-json", `${label} is not valid UTF-8`);
  }
}

function parseJsonText(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    fail("invalid-json", `${label} is not valid JSON`);
  }
}

function decodeBase64(value: string, name: string): Uint8Array {
  if (value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) {
    fail("invalid-files", `file "${name}" has invalid base64 content`);
  }
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  const estimated = (value.length / 4) * 3 - padding;
  if (estimated > DAPP_LIMITS.fileBytes) {
    fail(
      "limit-exceeded",
      `file "${name}" exceeds ${DAPP_LIMITS.fileBytes} bytes`,
    );
  }
  let binary: string;
  try {
    binary = atob(value);
  } catch {
    fail("invalid-files", `file "${name}" has invalid base64 content`);
  }
  if (binary.length !== estimated) {
    fail("invalid-files", `file "${name}" has invalid base64 content`);
  }
  const content = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    content[index] = binary.charCodeAt(index);
  }
  return content;
}

function decodeJsonFile(value: unknown, name: string): Uint8Array {
  let content: Uint8Array;
  if (typeof value === "string") {
    content = encoder.encode(value);
  } else if (isRecord(value)) {
    const keys = Object.keys(value);
    if (
      keys.length !== 2 ||
      !keys.includes("encoding") ||
      !keys.includes("content") ||
      value["encoding"] !== "base64" ||
      typeof value["content"] !== "string"
    ) {
      fail(
        "invalid-files",
        `file "${name}" must be a UTF-8 string or { encoding: "base64", content: string }`,
      );
    }
    content = decodeBase64(value["content"], name);
  } else {
    fail(
      "invalid-files",
      `file "${name}" must be a UTF-8 string or a base64 file object`,
    );
  }
  if (content.byteLength > DAPP_LIMITS.fileBytes) {
    fail(
      "limit-exceeded",
      `file "${name}" exceeds ${DAPP_LIMITS.fileBytes} bytes`,
    );
  }
  return content;
}

function finishPackage(
  format: DappPackageFormat,
  manifest: DappManifest,
  files: Map<string, Uint8Array>,
): DappPackage {
  if (!files.has(manifest.entry)) {
    fail(
      "missing-entry",
      `entry file "${manifest.entry}" is missing from the package`,
    );
  }
  return { format, manifest, files };
}

function parseJsonPackage(bytes: Uint8Array): DappPackage {
  const root = parseJsonText(decodeUtf8(bytes, "package"), "package");
  if (!isRecord(root)) {
    fail("wrong-schema", "JSON .dapp root must be an object");
  }
  const rootKeys = Object.keys(root);
  if (
    rootKeys.some((key) => !JSON_ROOT_FIELDS.has(key)) ||
    root["schema"] !== "deskweb.dapp" ||
    root["version"] !== 1 ||
    !("manifest" in root) ||
    !("files" in root)
  ) {
    fail(
      "wrong-schema",
      'expected { "schema": "deskweb.dapp", "version": 1, "manifest": {...}, "files": {...} }',
    );
  }

  let manifestJson: string | undefined;
  try {
    manifestJson = JSON.stringify(root["manifest"]);
  } catch {
    fail("invalid-json", "manifest cannot be serialized");
  }
  if (manifestJson === undefined) {
    fail("invalid-json", "manifest is missing");
  }
  const manifestBytes = encoder.encode(manifestJson);
  if (manifestBytes.byteLength > DAPP_LIMITS.manifestBytes) {
    fail(
      "limit-exceeded",
      `manifest exceeds ${DAPP_LIMITS.manifestBytes} bytes`,
    );
  }
  let manifest: DappManifest;
  try {
    manifest = parseDappManifest(root["manifest"]);
  } catch (error) {
    if (error instanceof DappPackageError) {
      throw error;
    }
    throw new DappPackageError("invalid-manifest", "manifest is invalid");
  }

  const rawFiles = root["files"];
  if (!isRecord(rawFiles)) {
    fail(
      "invalid-files",
      "files must be an object keyed by package-relative path",
    );
  }
  const names = Object.keys(rawFiles);
  if (names.length > DAPP_LIMITS.payloadFiles) {
    fail(
      "limit-exceeded",
      `package contains more than ${DAPP_LIMITS.payloadFiles} payload files`,
    );
  }
  const files = new Map<string, Uint8Array>();
  let unpackedTotal = manifestBytes.byteLength;
  for (const name of names) {
    if (!isSafeDappPath(name)) {
      fail("invalid-path", `unsafe payload path "${name}"`);
    }
    if (name === MANIFEST_NAME) {
      fail(
        "invalid-files",
        "manifest.json is reserved and cannot be a payload file",
      );
    }
    const content = decodeJsonFile(rawFiles[name], name);
    unpackedTotal += content.byteLength;
    if (unpackedTotal > DAPP_LIMITS.unpackedBytes) {
      fail(
        "limit-exceeded",
        `package contents exceed ${DAPP_LIMITS.unpackedBytes} unpacked bytes`,
      );
    }
    files.set(name, content);
  }
  return finishPackage("json", manifest, files);
}

async function parseZipPackage(bytes: Uint8Array): Promise<DappPackage> {
  const rawFiles = await readDappZip(bytes);
  const manifestBytes = rawFiles.get(MANIFEST_NAME);
  if (!manifestBytes) {
    fail("missing-manifest", "ZIP package does not contain manifest.json");
  }
  if (manifestBytes.byteLength > DAPP_LIMITS.manifestBytes) {
    fail(
      "limit-exceeded",
      `manifest exceeds ${DAPP_LIMITS.manifestBytes} bytes`,
    );
  }
  const manifest = parseDappManifest(
    parseJsonText(decodeUtf8(manifestBytes, "manifest.json"), "manifest.json"),
  );
  rawFiles.delete(MANIFEST_NAME);
  return finishPackage("zip", manifest, rawFiles);
}

/**
 * Parse and validate an untrusted .dapp package. Accepts a JSON string, an
 * ArrayBuffer or a Uint8Array; ZIP signatures are detected from their bytes.
 */
export async function parseDappPackage(
  input: string | ArrayBuffer | Uint8Array,
): Promise<DappPackage> {
  const bytes = packageBytes(input);
  if (bytes.byteLength >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return parseZipPackage(bytes);
  }
  return parseJsonPackage(bytes);
}
