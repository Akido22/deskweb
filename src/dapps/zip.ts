/**
 * Minimal, dependency-free ZIP reader for .dapp packages.
 *
 * Supports stored and raw-deflated regular files (ZIP methods 0 and 8), UTF-8
 * names and the standard central directory. Encryption, ZIP64, symlinks and
 * other special entries are rejected. Every path and size is checked before
 * decompression, and CRC-32 is verified afterwards.
 */
import { DAPP_LIMITS, DappPackageError, isSafeDappPath } from "./manifest";

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;
const MAX_EOCD_COMMENT = 0xffff;
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function fail(
  code:
    | "invalid-archive"
    | "invalid-path"
    | "limit-exceeded"
    | "unsupported-compression"
    | "duplicate-file"
    | "checksum-mismatch",
  message: string,
): never {
  throw new DappPackageError(code, message);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) {
    return false;
  }
  for (let index = 0; index < left.byteLength; index += 1) {
    if (left[index] !== right[index]) {
      return false;
    }
  }
  return true;
}

async function inflateRaw(
  compressed: Uint8Array,
  expectedSize: number,
  maxFileBytes: number,
): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "function") {
    fail(
      "unsupported-compression",
      "this runtime cannot decompress raw-deflated ZIP entries",
    );
  }
  if (compressed.byteLength === 0) {
    if (expectedSize === 0) {
      return new Uint8Array(0);
    }
    fail("invalid-archive", "deflated ZIP entry has no compressed data");
  }

  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const writing = (async () => {
    try {
      await writer.write(compressed.slice());
      await writer.close();
    } catch (error) {
      try {
        await writer.abort(error);
      } catch {
        // The stream is already failed; reader.read() carries the error.
      }
      throw error;
    }
  })();
  // A failed writer rejects reader.read(); observe this promise early so a
  // malformed archive never produces an unhandled rejection.
  void writing.catch(() => undefined);

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) {
        break;
      }
      total += part.value.byteLength;
      if (total > expectedSize || total > maxFileBytes) {
        await reader.cancel().catch(() => undefined);
        throw new DappPackageError(
          "invalid-archive",
          "ZIP entry expands beyond its declared size or the safe limit",
        );
      }
      chunks.push(part.value);
    }
    await writing;
  } catch (error) {
    if (error instanceof DappPackageError) {
      throw error;
    }
    fail("invalid-archive", "ZIP entry contains invalid compressed data");
  } finally {
    reader.releaseLock();
  }

  if (total !== expectedSize) {
    fail("invalid-archive", "ZIP entry size does not match its header");
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

interface CentralRecord {
  name: string;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  dataStart: number;
}

export interface ZipReadOptions {
  /** Maximum number of file entries (defaults to .dapp payload + manifest). */
  maxFiles?: number;
  /** Maximum uncompressed bytes of one entry. */
  maxFileBytes?: number;
  /** Maximum uncompressed bytes across the archive. */
  maxUnpackedBytes?: number;
  /** Path validator; defaults to the strict .dapp POSIX path rules. */
  isSafePath?: (path: string) => boolean;
}

/**
 * Read a .dapp ZIP into an in-memory map. Directory entries are validated and
 * ignored; all returned values are fresh Uint8Array copies.
 */
export async function readDappZip(
  bytes: Uint8Array,
  options: ZipReadOptions = {},
): Promise<Map<string, Uint8Array>> {
  const maxFiles = options.maxFiles ?? DAPP_LIMITS.payloadFiles + 1;
  const maxFileBytes = options.maxFileBytes ?? DAPP_LIMITS.fileBytes;
  const maxUnpackedBytes =
    options.maxUnpackedBytes ?? DAPP_LIMITS.unpackedBytes;
  const isSafePath = options.isSafePath ?? isSafeDappPath;
  const length = bytes.byteLength;
  if (length < 22) {
    fail("invalid-archive", "ZIP archive is truncated");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (offset: number): number => view.getUint16(offset, true);
  const u32 = (offset: number): number => view.getUint32(offset, true);

  const minimumEocd = Math.max(0, length - 22 - MAX_EOCD_COMMENT);
  let eocd = -1;
  for (let offset = length - 22; offset >= minimumEocd; offset -= 1) {
    if (
      u32(offset) === EOCD_SIGNATURE &&
      u16(offset + 20) === length - (offset + 22)
    ) {
      eocd = offset;
      break;
    }
  }
  if (eocd < 0) {
    fail("invalid-archive", "ZIP end-of-central-directory record not found");
  }
  if (u16(eocd + 4) !== 0 || u16(eocd + 6) !== 0) {
    fail("invalid-archive", "multi-disk ZIP archives are not supported");
  }
  const entriesOnDisk = u16(eocd + 8);
  const entryCount = u16(eocd + 10);
  const centralSize = u32(eocd + 12);
  const centralOffset = u32(eocd + 16);
  if (entriesOnDisk !== entryCount) {
    fail("invalid-archive", "ZIP entry count is inconsistent");
  }
  if (
    entryCount === 0 ||
    entryCount === 0xffff ||
    centralSize === 0xffffffff ||
    centralOffset === 0xffffffff
  ) {
    fail("invalid-archive", "empty or ZIP64 archives are not supported");
  }
  if (centralOffset + centralSize > eocd) {
    fail("invalid-archive", "ZIP central directory is out of bounds");
  }

  const centralEnd = centralOffset + centralSize;
  let cursor = centralOffset;
  const records: CentralRecord[] = [];
  const seen = new Set<string>();
  let unpackedTotal = 0;
  let fileEntries = 0;

  for (let index = 0; index < entryCount; index += 1) {
    if (cursor + 46 > centralEnd || u32(cursor) !== CENTRAL_SIGNATURE) {
      fail("invalid-archive", "ZIP central directory entry is malformed");
    }
    const flags = u16(cursor + 8);
    const method = u16(cursor + 10);
    const expectedCrc = u32(cursor + 16);
    const compressedSize = u32(cursor + 20);
    const uncompressedSize = u32(cursor + 24);
    const nameLength = u16(cursor + 28);
    const extraLength = u16(cursor + 30);
    const commentLength = u16(cursor + 32);
    const diskStart = u16(cursor + 34);
    const externalAttributes = u32(cursor + 38);
    const localOffset = u32(cursor + 42);
    const nameStart = cursor + 46;
    const nextCursor = nameStart + nameLength + extraLength + commentLength;
    if (nextCursor > centralEnd) {
      fail("invalid-archive", "ZIP central directory entry is out of bounds");
    }
    if (diskStart !== 0) {
      fail("invalid-archive", "multi-disk ZIP archives are not supported");
    }
    if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0) {
      fail("invalid-archive", "encrypted ZIP entries are not supported");
    }
    if ((flags & 0x2000) !== 0) {
      fail("invalid-archive", "patched ZIP entries are not supported");
    }
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      fail("invalid-archive", "ZIP64 archives are not supported");
    }
    if (method !== 0 && method !== 8) {
      fail(
        "unsupported-compression",
        `ZIP compression method ${method} is not supported`,
      );
    }

    let name: string;
    try {
      name = UTF8_DECODER.decode(
        bytes.subarray(nameStart, nameStart + nameLength),
      );
    } catch {
      fail("invalid-archive", "ZIP entry name is not valid UTF-8");
    }
    const nameBytes = bytes.slice(nameStart, nameStart + nameLength);
    const isDirectory = name.endsWith("/");
    if (isDirectory) {
      const directoryPath = name.slice(0, -1);
      if (directoryPath.length === 0 || !isSafePath(directoryPath)) {
        fail("invalid-path", `unsafe ZIP directory path "${name}"`);
      }
      if (uncompressedSize !== 0 || compressedSize !== 0) {
        fail("invalid-archive", "ZIP directory entry is malformed");
      }
      cursor = nextCursor;
      continue;
    }

    if (!isSafePath(name)) {
      fail("invalid-path", `unsafe ZIP entry path "${name}"`);
    }
    if (seen.has(name)) {
      fail("duplicate-file", `ZIP contains duplicate file "${name}"`);
    }
    seen.add(name);
    fileEntries += 1;
    if (fileEntries > maxFiles) {
      fail("limit-exceeded", `ZIP contains more than ${maxFiles} files`);
    }

    const fileType = (externalAttributes >>> 16) & 0o170000;
    if (fileType !== 0 && fileType !== 0o100000) {
      fail("invalid-archive", `ZIP entry "${name}" is not a regular file`);
    }
    if (uncompressedSize > maxFileBytes) {
      fail(
        "limit-exceeded",
        `ZIP entry "${name}" exceeds ${maxFileBytes} bytes`,
      );
    }
    unpackedTotal += uncompressedSize;
    if (unpackedTotal > maxUnpackedBytes) {
      fail(
        "limit-exceeded",
        `ZIP contents exceed ${maxUnpackedBytes} unpacked bytes`,
      );
    }
    if (compressedSize > length) {
      fail("invalid-archive", `ZIP entry "${name}" is out of bounds`);
    }

    if (
      localOffset + 30 > centralOffset ||
      u32(localOffset) !== LOCAL_SIGNATURE
    ) {
      fail("invalid-archive", `ZIP local header for "${name}" is malformed`);
    }
    const localFlags = u16(localOffset + 6);
    const localMethod = u16(localOffset + 8);
    const localNameLength = u16(localOffset + 26);
    const localExtraLength = u16(localOffset + 28);
    const localNameStart = localOffset + 30;
    const dataStart = localNameStart + localNameLength + localExtraLength;
    if (
      (localFlags & 0x0001) !== 0 ||
      localMethod !== method ||
      localNameStart + localNameLength > centralOffset ||
      dataStart + compressedSize > centralOffset ||
      !equalBytes(
        bytes.subarray(localNameStart, localNameStart + localNameLength),
        nameBytes,
      )
    ) {
      fail("invalid-archive", `ZIP local header for "${name}" is inconsistent`);
    }

    records.push({
      name,
      method,
      crc: expectedCrc,
      compressedSize,
      uncompressedSize,
      dataStart,
    });
    cursor = nextCursor;
  }

  if (cursor !== centralEnd) {
    fail("invalid-archive", "ZIP central directory length is inconsistent");
  }

  const files = new Map<string, Uint8Array>();
  for (const record of records) {
    const compressed = bytes.subarray(
      record.dataStart,
      record.dataStart + record.compressedSize,
    );
    let content: Uint8Array;
    if (record.method === 0) {
      if (record.compressedSize !== record.uncompressedSize) {
        fail(
          "invalid-archive",
          `stored ZIP entry "${record.name}" has inconsistent sizes`,
        );
      }
      content = compressed.slice();
    } else {
      content = await inflateRaw(
        compressed,
        record.uncompressedSize,
        maxFileBytes,
      );
    }
    if (crc32(content) !== record.crc) {
      fail(
        "checksum-mismatch",
        `CRC-32 mismatch for ZIP entry "${record.name}"`,
      );
    }
    files.set(record.name, content);
  }
  return files;
}
