import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "public", "icons");

const COLORS = {
  beige: "#c3b091",
  blue: "#000080",
  black: "#000000",
  green: "#00aa00",
  yellow: "#aaaa00",
  gray: "#808080",
};

// Monochrome desktop-monitor artwork in a 64×64 design space.
const ART = [
  { x: 6, y: 8, w: 52, h: 38, color: COLORS.blue },
  { x: 10, y: 12, w: 44, h: 30, color: COLORS.black },
  { x: 14, y: 16, w: 8, h: 2, color: COLORS.green },
  { x: 14, y: 20, w: 24, h: 2, color: COLORS.green },
  { x: 14, y: 24, w: 16, h: 2, color: COLORS.green },
  { x: 14, y: 28, w: 20, h: 2, color: COLORS.yellow },
  { x: 24, y: 46, w: 16, h: 6, color: COLORS.gray },
  { x: 18, y: 52, w: 28, h: 4, color: COLORS.black },
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, "ascii");
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function parseColor(hex) {
  return [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
}

function fillRect(pixels, size, x, y, w, h, hex) {
  const [r, g, b] = parseColor(hex);
  const left = Math.max(0, Math.round(x));
  const top = Math.max(0, Math.round(y));
  const right = Math.min(size, Math.round(x + w));
  const bottom = Math.min(size, Math.round(y + h));
  for (let py = top; py < bottom; py += 1) {
    for (let px = left; px < right; px += 1) {
      const offset = (py * size + px) * 4;
      pixels[offset] = r;
      pixels[offset + 1] = g;
      pixels[offset + 2] = b;
      pixels[offset + 3] = 255;
    }
  }
}

function renderIcon(size, artworkScale) {
  const pixels = Buffer.alloc(size * size * 4);
  fillRect(pixels, size, 0, 0, size, size, COLORS.beige);
  const unit = (size / 64) * artworkScale;
  const offset = (size - 64 * unit) / 2;
  for (const rect of ART) {
    fillRect(
      pixels,
      size,
      offset + rect.x * unit,
      offset + rect.y * unit,
      rect.w * unit,
      rect.h * unit,
      rect.color,
    );
  }
  return pixels;
}

function makePng(size, artworkScale) {
  const pixels = renderIcon(size, artworkScale);
  const stride = size * 4;
  const scanlines = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y += 1) {
    scanlines[y * (stride + 1)] = 0;
    pixels.copy(scanlines, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(scanlines, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT_DIR, { recursive: true });
const outputs = [
  ["icon-180.png", 180, 1],
  ["icon-192.png", 192, 1],
  ["icon-512.png", 512, 1],
  ["icon-maskable-192.png", 192, 0.72],
  ["icon-maskable-512.png", 512, 0.72],
];

for (const [name, size, scale] of outputs) {
  writeFileSync(join(OUT_DIR, name), makePng(size, scale));
}

console.log(`Generated ${outputs.length} PWA icons in ${OUT_DIR}`);
