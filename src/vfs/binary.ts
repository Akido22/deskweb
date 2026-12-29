/**
 * Small binary helpers shared by the VFS backends, Paint and File Manager.
 * Text is always UTF-8; snapshots encode bytes as base64 so they stay JSON.
 */

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export const TEXT_MIME = "text/plain;charset=utf-8";
export const BINARY_MIME = "application/octet-stream";

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  txt: TEXT_MIME,
  log: TEXT_MIME,
  bat: TEXT_MIME,
  json: "application/json",
  html: "text/html;charset=utf-8",
  css: "text/css;charset=utf-8",
  js: "text/javascript;charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
};

export function encodeUtf8(text: string): Uint8Array {
  return encoder.encode(text);
}

export function decodeUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

/** Best-effort MIME type from a DOS path's extension. */
export function inferMimeType(path: string): string {
  const name = path.slice(
    Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")) + 1,
  );
  const dot = name.lastIndexOf(".");
  if (dot < 0) {
    return BINARY_MIME;
  }
  return MIME_BY_EXTENSION[name.slice(dot + 1).toLowerCase()] ?? BINARY_MIME;
}

/** Base64 of arbitrary bytes, chunked so large files never blow the stack. */
export function encodeBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const chunk = bytes.subarray(offset, offset + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/** Decode base64 or return null when the text is not valid base64. */
export function decodeBase64(value: string): Uint8Array | null {
  const compact = value.replace(/\s+/g, "");
  try {
    const binary = atob(compact);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

export interface DecodedDataUrl {
  bytes: Uint8Array;
  mime: string;
}

/** Decode a `data:<mime>;base64,...` URL, or null when it is not one. */
export function decodeDataUrl(value: string): DecodedDataUrl | null {
  const match = /^data:([^;,]+)?(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(
    value.trim(),
  );
  if (!match) {
    return null;
  }
  const bytes = decodeBase64(match[2] ?? "");
  if (!bytes) {
    return null;
  }
  return {
    bytes,
    mime: match[1] ?? BINARY_MIME,
  };
}

/** Encode bytes as a data URL; only used as a browser-API fallback. */
export function encodeDataUrl(bytes: Uint8Array, mime: string): string {
  return `data:${mime};base64,${encodeBase64(bytes)}`;
}

/** Wrap bytes in a Blob with typed MIME. */
export function bytesToBlob(bytes: Uint8Array, mime: string): Blob {
  return new Blob([bytes as unknown as BlobPart], { type: mime });
}

/** Cross-realm-safe ArrayBuffer check (IndexedDB values can be foreign). */
export function isArrayBuffer(value: unknown): value is ArrayBuffer {
  return (
    (typeof ArrayBuffer !== "undefined" && value instanceof ArrayBuffer) ||
    Object.prototype.toString.call(value) === "[object ArrayBuffer]"
  );
}

/** Cross-realm-safe Blob check. */
export function isBlob(value: unknown): value is Blob {
  return (
    (typeof Blob !== "undefined" && value instanceof Blob) ||
    Object.prototype.toString.call(value) === "[object Blob]"
  );
}

/** True when the bytes start with the PNG magic signature. */
export function hasPngSignature(bytes: Uint8Array): boolean {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  return (
    bytes.length >= signature.length &&
    signature.every((value, index) => bytes[index] === value)
  );
}

/** True when the bytes start with the JPEG SOI + marker prefix (FF D8 FF). */
export function hasJpegSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 3 &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  );
}

export type ImageKind = "png" | "jpeg" | "gif" | "webp";

/** Best-effort image format detection from magic bytes, not the file name. */
export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  if (hasPngSignature(bytes)) {
    return "png";
  }
  if (hasJpegSignature(bytes)) {
    return "jpeg";
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return "gif";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

export type AudioKind = "mp3" | "wav" | "ogg";

/** True for the "OggS" capture pattern (audio or video Ogg container). */
export function isOggContainer(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 4 &&
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  );
}

/**
 * Best-effort Ogg video check: Theora streams carry a "\x80theora"
 * identification packet near the start of the container.
 */
export function hasOggTheoraVideo(bytes: Uint8Array): boolean {
  if (!isOggContainer(bytes)) {
    return false;
  }
  const needle = "theora";
  const limit = Math.min(bytes.length, 4096) - needle.length;
  for (let offset = 0; offset <= limit; offset += 1) {
    let match = true;
    for (let index = 0; index < needle.length; index += 1) {
      if (bytes[offset + index] !== needle.charCodeAt(index)) {
        match = false;
        break;
      }
    }
    if (match) {
      return true;
    }
  }
  return false;
}

/** Best-effort audio format detection from magic bytes. */
export function detectAudioKind(bytes: Uint8Array): AudioKind | null {
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return "wav";
  }
  if (isOggContainer(bytes)) {
    return "ogg";
  }
  if (
    bytes.length >= 3 &&
    bytes[0] === 0x49 &&
    bytes[1] === 0x44 &&
    bytes[2] === 0x33
  ) {
    return "mp3";
  }
  // Bare MPEG audio frames start with eleven set bits.
  if (
    bytes.length >= 2 &&
    bytes[0] === 0xff &&
    ((bytes[1] ?? 0) & 0xe0) === 0xe0
  ) {
    return "mp3";
  }
  return null;
}

export type VideoKind = "mp4" | "webm" | "ogv";

/** Best-effort video container detection from magic bytes. */
export function detectVideoKind(bytes: Uint8Array): VideoKind | null {
  // ISO BMFF (MP4/MOV family): a box whose type is "ftyp" starts at byte 4.
  if (
    bytes.length >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return "mp4";
  }
  // WebM/Matroska EBML header.
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return "webm";
  }
  if (hasOggTheoraVideo(bytes)) {
    return "ogv";
  }
  return null;
}
