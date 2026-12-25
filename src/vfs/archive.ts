/**
 * File Manager ZIP/TAR support. ZIP reading is the same parser used for .dapp
 * packages, with explicit limits/path rules; ZIP writing is stored-only and
 * TAR reading covers regular files, directories and common long-name headers.
 */
import { DappPackageError } from "../dapps/manifest";
import { crc32, readDappZip } from "../dapps/zip";
import {
  fail,
  MAX_DEPTH,
  ok,
  validateName,
  type Result,
  type Vfs,
} from "./types";

export const ARCHIVE_LIMITS = {
  files: 256,
  fileBytes: 16 * 1024 * 1024,
  unpackedBytes: 32 * 1024 * 1024,
  pathChars: 1024,
} as const;

export interface ArchiveImportResult {
  format: "zip" | "tar";
  files: number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const TAR_BLOCK = 512;

/** Safe relative archive path: forward slashes, VFS-valid segments, no escapes. */
export function isSafeArchivePath(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > ARCHIVE_LIMITS.pathChars
  ) {
    return false;
  }
  const segments = value.split("/");
  return (
    segments.length <= MAX_DEPTH &&
    segments.every(
      (segment) => segment.length > 0 && validateName(segment) === null,
    )
  );
}

function archiveError(
  code:
    "invalid-archive" | "invalid-path" | "limit-exceeded" | "duplicate-file",
  message: string,
): never {
  throw new DappPackageError(code, message);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function tarString(bytes: Uint8Array, start: number, length: number): string {
  const field = bytes.subarray(start, start + length);
  const zero = field.indexOf(0);
  return decoder.decode(zero < 0 ? field : field.subarray(0, zero));
}

function tarNumber(
  header: Uint8Array,
  start: number,
  length: number,
  allowEmpty = false,
): number | null {
  const raw = decoder
    .decode(header.subarray(start, start + length))
    .replace(/\0.*$/, "")
    .trim();
  if (raw === "") {
    return allowEmpty ? 0 : null;
  }
  if (!/^[0-7]+$/.test(raw)) {
    return null;
  }
  const value = Number.parseInt(raw, 8);
  return Number.isSafeInteger(value) ? value : null;
}

function parsePax(data: Uint8Array): Map<string, string> {
  const records = new Map<string, string>();
  const text = decoder.decode(data);
  let position = 0;
  while (position < text.length) {
    const space = text.indexOf(" ", position);
    if (space < 0) {
      break;
    }
    const length = Number(text.slice(position, space));
    if (
      !Number.isInteger(length) ||
      length <= space - position + 2 ||
      position + length > text.length
    ) {
      archiveError("invalid-archive", "TAR PAX record is malformed");
    }
    const record = text.slice(space + 1, position + length - 1);
    const equals = record.indexOf("=");
    if (equals > 0) {
      records.set(record.slice(0, equals), record.slice(equals + 1));
    }
    position += length;
  }
  return records;
}

function safeTarName(rawName: string, isDirectory: boolean): string {
  let name = rawName.replace(/^(?:\.\/)+/, "").replace(/\/+/g, "/");
  if (isDirectory) {
    name = name.replace(/\/+$/, "");
  }
  if (!isSafeArchivePath(name)) {
    archiveError("invalid-path", `Unsafe TAR entry path "${rawName}"`);
  }
  return name;
}

/** Parse regular files from an USTAR/GNU/PAX TAR; links and devices are rejected. */
export function parseTar(bytes: Uint8Array): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  let offset = 0;
  let sawHeader = false;
  let zeroBlocks = 0;
  let totalBytes = 0;
  let paxPath: string | null = null;
  let paxSize: number | null = null;
  let longName: string | null = null;

  while (offset + TAR_BLOCK <= bytes.byteLength) {
    const header = bytes.subarray(offset, offset + TAR_BLOCK);
    if (header.every((byte) => byte === 0)) {
      offset += TAR_BLOCK;
      zeroBlocks += 1;
      if (zeroBlocks >= 2) {
        break;
      }
      continue;
    }
    zeroBlocks = 0;
    sawHeader = true;

    const storedChecksum = tarNumber(header, 148, 8);
    if (storedChecksum === null) {
      archiveError("invalid-archive", "TAR header checksum is missing");
    }
    let actualChecksum = 0;
    for (let index = 0; index < TAR_BLOCK; index += 1) {
      actualChecksum +=
        index >= 148 && index < 156 ? 0x20 : (header[index] ?? 0);
    }
    if (actualChecksum !== storedChecksum) {
      archiveError("invalid-archive", "TAR header checksum mismatch");
    }

    const type = String.fromCharCode(header[156] ?? 0);
    const size = paxSize ?? tarNumber(header, 124, 12, true);
    if (size === null || size < 0) {
      archiveError("invalid-archive", "TAR entry size is invalid");
    }
    const dataStart = offset + TAR_BLOCK;
    const dataEnd = dataStart + size;
    const nextOffset = dataStart + Math.ceil(size / TAR_BLOCK) * TAR_BLOCK;
    if (dataEnd > bytes.byteLength || nextOffset > bytes.byteLength) {
      archiveError("invalid-archive", "TAR entry is truncated");
    }
    const content = bytes.subarray(dataStart, dataEnd);
    offset = nextOffset;

    if (type === "x" || type === "g") {
      if (type === "x") {
        const pax = parsePax(content);
        if (pax.has("path")) {
          paxPath = pax.get("path") ?? null;
        }
        if (pax.has("size")) {
          const parsed = Number(pax.get("size"));
          if (!Number.isSafeInteger(parsed) || parsed < 0) {
            archiveError("invalid-archive", "TAR PAX size is invalid");
          }
          paxSize = parsed;
        }
      }
      continue;
    }
    if (type === "L") {
      longName = decoder.decode(content).replace(/\0+$/, "");
      continue;
    }
    if (type === "K") {
      continue;
    }

    const prefix = tarString(header, 345, 155);
    const baseName = tarString(header, 0, 100);
    const rawName =
      paxPath ?? longName ?? (prefix ? `${prefix}/${baseName}` : baseName);
    paxPath = null;
    paxSize = null;
    longName = null;

    if (type === "5") {
      safeTarName(rawName, true);
      continue;
    }
    if (type !== "0" && type !== "\0" && type !== "7") {
      archiveError(
        "invalid-archive",
        `TAR entry "${rawName}" has unsupported type "${type}"`,
      );
    }
    const name = safeTarName(rawName, false);
    if (files.has(name)) {
      archiveError("duplicate-file", `TAR contains duplicate file "${name}"`);
    }
    if (files.size >= ARCHIVE_LIMITS.files) {
      archiveError(
        "limit-exceeded",
        `TAR contains more than ${ARCHIVE_LIMITS.files} files`,
      );
    }
    if (size > ARCHIVE_LIMITS.fileBytes) {
      archiveError(
        "limit-exceeded",
        `TAR entry "${name}" exceeds ${ARCHIVE_LIMITS.fileBytes} bytes`,
      );
    }
    totalBytes += size;
    if (totalBytes > ARCHIVE_LIMITS.unpackedBytes) {
      archiveError(
        "limit-exceeded",
        `TAR contents exceed ${ARCHIVE_LIMITS.unpackedBytes} unpacked bytes`,
      );
    }
    files.set(name, content.slice());
  }

  if (!sawHeader || files.size === 0) {
    archiveError("invalid-archive", "TAR archive is empty or truncated");
  }
  return files;
}

/** Write a small stored-only (method 0) ZIP; no external dependencies. */
export function createZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  if (files.size === 0) {
    archiveError("invalid-archive", "ZIP archive has no files");
  }
  if (files.size > 0xffff) {
    archiveError("limit-exceeded", "ZIP archive has too many files");
  }
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  let totalBytes = 0;
  let count = 0;

  for (const [path, data] of files) {
    if (!isSafeArchivePath(path)) {
      archiveError("invalid-path", `Unsafe ZIP entry path "${path}"`);
    }
    const name = encoder.encode(path);
    if (name.byteLength > 0xffff) {
      archiveError("limit-exceeded", "ZIP entry name is too long");
    }
    if (data.byteLength > ARCHIVE_LIMITS.fileBytes) {
      archiveError("limit-exceeded", `ZIP entry "${path}" is too large`);
    }
    totalBytes += data.byteLength;
    if (totalBytes > ARCHIVE_LIMITS.unpackedBytes) {
      archiveError("limit-exceeded", "ZIP contents are too large");
    }
    const sum = crc32(data);

    const local = new Uint8Array(30 + name.byteLength);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, 0x0800, true);
    localView.setUint16(8, 0, true);
    localView.setUint16(10, 0, true);
    localView.setUint16(12, 0x21, true);
    localView.setUint32(14, sum, true);
    localView.setUint32(18, data.byteLength, true);
    localView.setUint32(22, data.byteLength, true);
    localView.setUint16(26, name.byteLength, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    chunks.push(local, data.slice());

    const record = new Uint8Array(46 + name.byteLength);
    const recordView = new DataView(record.buffer);
    recordView.setUint32(0, 0x02014b50, true);
    recordView.setUint16(4, 20, true);
    recordView.setUint16(6, 20, true);
    recordView.setUint16(8, 0x0800, true);
    recordView.setUint16(10, 0, true);
    recordView.setUint16(12, 0, true);
    recordView.setUint16(14, 0x21, true);
    recordView.setUint32(16, sum, true);
    recordView.setUint32(20, data.byteLength, true);
    recordView.setUint32(24, data.byteLength, true);
    recordView.setUint16(28, name.byteLength, true);
    recordView.setUint16(30, 0, true);
    recordView.setUint16(32, 0, true);
    recordView.setUint16(34, 0, true);
    recordView.setUint16(36, 0, true);
    recordView.setUint32(38, 0, true);
    recordView.setUint32(42, offset, true);
    record.set(name, 46);
    central.push(record);
    offset += local.byteLength + data.byteLength;
    count += 1;
  }

  const centralOffset = offset;
  let centralSize = 0;
  for (const record of central) {
    chunks.push(record);
    centralSize += record.byteLength;
  }
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, count, true);
  endView.setUint16(10, count, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralOffset, true);
  endView.setUint16(20, 0, true);
  chunks.push(end);

  const result = new Uint8Array(offset + centralSize + end.byteLength);
  let cursor = 0;
  for (const chunk of chunks) {
    result.set(chunk, cursor);
    cursor += chunk.byteLength;
  }
  return result;
}

export interface ParsedArchive {
  format: "zip" | "tar";
  files: Map<string, Uint8Array>;
}

/** Detect ZIP/TAR by name, then magic, and return validated regular files. */
export async function parseArchive(
  bytes: Uint8Array,
  filename = "",
): Promise<ParsedArchive> {
  const lower = filename.toLowerCase();
  const looksZip =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 3 || bytes[2] === 5 || bytes[2] === 7) &&
    (bytes[3] === 4 || bytes[3] === 6 || bytes[3] === 8);
  const looksTar =
    bytes.byteLength >= 262 &&
    decoder.decode(bytes.subarray(257, 262)) === "ustar";
  const format: "zip" | "tar" =
    lower.endsWith(".tar") || (!looksZip && looksTar) ? "tar" : "zip";
  if (format === "tar") {
    return { format, files: parseTar(bytes) };
  }
  const files = await readDappZip(bytes, {
    maxFiles: ARCHIVE_LIMITS.files,
    maxFileBytes: ARCHIVE_LIMITS.fileBytes,
    maxUnpackedBytes: ARCHIVE_LIMITS.unpackedBytes,
    isSafePath: isSafeArchivePath,
  });
  return { format, files };
}

function childPath(parent: string, name: string): string {
  return parent.endsWith("\\") ? `${parent}${name}` : `${parent}\\${name}`;
}

/** Read a selected VFS file/folder into archive-relative file entries. */
export async function collectVfsArchive(
  vfs: Vfs,
  sourcePath: string,
): Promise<Result<Map<string, Uint8Array>>> {
  const normalized = vfs.normalize(sourcePath, "c:\\");
  if (!normalized.ok) {
    return normalized;
  }
  const stat = await vfs.stat(normalized.value);
  if (!stat.ok) {
    return stat;
  }
  const files = new Map<string, Uint8Array>();
  let total = 0;

  const addFile = async (
    absolute: string,
    relative: string,
  ): Promise<Result<void>> => {
    if (files.size >= ARCHIVE_LIMITS.files) {
      return fail("E_IO", "Archive has too many files");
    }
    const fileStat = await vfs.stat(absolute);
    if (!fileStat.ok) {
      return fileStat;
    }
    if (fileStat.value.size > ARCHIVE_LIMITS.fileBytes) {
      return fail("E_IO", `File is too large for the archive: ${relative}`);
    }
    total += fileStat.value.size;
    if (total > ARCHIVE_LIMITS.unpackedBytes) {
      return fail("E_IO", "Selected files are too large for the archive");
    }
    const bytes = await vfs.readBinary(absolute);
    if (!bytes.ok) {
      return bytes;
    }
    files.set(relative, new Uint8Array(bytes.value));
    return ok(undefined);
  };

  const walk = async (
    absolute: string,
    prefix: string,
  ): Promise<Result<void>> => {
    const children = await vfs.ls(absolute);
    if (!children.ok) {
      return children;
    }
    for (const child of children.value) {
      const relative = prefix ? `${prefix}/${child.name}` : child.name;
      const next = childPath(absolute, child.name);
      const result =
        child.type === "dir"
          ? await walk(next, relative)
          : await addFile(next, relative);
      if (!result.ok) {
        return result;
      }
    }
    return ok(undefined);
  };

  if (stat.value.type === "file") {
    const added = await addFile(normalized.value, stat.value.name);
    return added.ok ? ok(files) : added;
  }
  const walked = await walk(normalized.value, stat.value.name);
  if (!walked.ok) {
    return walked;
  }
  return files.size === 0
    ? fail("E_IO", "Folder has no files to export")
    : ok(files);
}

/** Validate the whole archive, then extract into basePath without overwriting. */
export async function importArchiveToVfs(
  vfs: Vfs,
  basePath: string,
  bytes: Uint8Array,
  filename: string,
): Promise<Result<ArchiveImportResult>> {
  const base = vfs.normalize(basePath, "c:\\");
  if (!base.ok) {
    return base;
  }
  const baseStat = await vfs.stat(base.value);
  if (!baseStat.ok) {
    return baseStat;
  }
  if (baseStat.value.type !== "dir") {
    return fail("E_NOT_A_DIR", "Import target is not a directory", base.value);
  }

  let parsed: ParsedArchive;
  try {
    parsed = await parseArchive(bytes, filename);
  } catch (error) {
    return fail("E_IO", errorMessage(error));
  }
  if (parsed.files.size === 0) {
    return fail("E_IO", "Archive has no files");
  }

  // Preflight every target before writing anything: no silent overwrites.
  for (const path of parsed.files.keys()) {
    const segments = path.split("/");
    let current = base.value;
    for (let index = 0; index < segments.length; index += 1) {
      current = childPath(current, segments[index] ?? "");
      const exists = await vfs.exists(current);
      if (!exists.ok) {
        return exists;
      }
      if (!exists.value) {
        continue;
      }
      if (index === segments.length - 1) {
        return fail(
          "E_ALREADY_EXISTS",
          `Archive target already exists: ${current}`,
          current,
        );
      }
      const stat = await vfs.stat(current);
      if (!stat.ok) {
        return stat;
      }
      if (stat.value.type !== "dir") {
        return fail(
          "E_ALREADY_EXISTS",
          `Archive path conflicts with a file: ${current}`,
          current,
        );
      }
    }
  }

  const created: string[] = [];
  const rollback = async (): Promise<void> => {
    for (const path of created.reverse()) {
      await vfs.rm(path, { recursive: true });
    }
  };

  for (const [path, data] of parsed.files) {
    const segments = path.split("/");
    let current = base.value;
    for (let index = 0; index < segments.length - 1; index += 1) {
      current = childPath(current, segments[index] ?? "");
      const exists = await vfs.exists(current);
      if (!exists.ok || exists.value) {
        continue;
      }
      const made = await vfs.mkdir(current);
      if (!made.ok) {
        await rollback();
        return made;
      }
      created.push(current);
    }
    const target = childPath(current, segments[segments.length - 1] ?? "");
    const written = await vfs.writeBinary(target, data);
    if (!written.ok) {
      await rollback();
      return written;
    }
    created.push(target);
  }
  return ok({ format: parsed.format, files: parsed.files.size });
}
