import { describe, expect, it } from "vitest";
import {
  collectVfsArchive,
  createZip,
  importArchiveToVfs,
  isSafeArchivePath,
  parseArchive,
} from "../src/vfs/archive";
import { encodeUtf8 } from "../src/vfs/binary";
import { MemoryVfs } from "../src/vfs";

const encoder = new TextEncoder();

function tarEntry(
  name: string,
  data: Uint8Array,
  type: "0" | "5" = "0",
): Uint8Array {
  const header = new Uint8Array(512);
  header.set(encoder.encode(name), 0);
  header.set(encoder.encode("0000644\0"), 100);
  header.set(encoder.encode("0000000\0"), 108);
  header.set(encoder.encode("0000000\0"), 116);
  header.set(
    encoder.encode(`${data.byteLength.toString(8).padStart(11, "0")}\0`),
    124,
  );
  header.set(encoder.encode("00000000000\0"), 136);
  header.fill(0x20, 148, 156);
  header[156] = type.charCodeAt(0);
  header.set(encoder.encode("ustar\0"), 257);
  header.set(encoder.encode("00"), 263);
  let checksum = 0;
  for (const byte of header) {
    checksum += byte;
  }
  header.set(encoder.encode(checksum.toString(8).padStart(6, "0")), 148);
  header[154] = 0;
  header[155] = 0x20;
  const padded = new Uint8Array(512 + Math.ceil(data.byteLength / 512) * 512);
  padded.set(header, 0);
  padded.set(data, 512);
  return padded;
}

function makeTar(
  entries: Array<{ name: string; data?: Uint8Array; type?: "0" | "5" }>,
): Uint8Array {
  const parts = entries.map((entry) =>
    tarEntry(entry.name, entry.data ?? new Uint8Array(0), entry.type ?? "0"),
  );
  const body = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const tar = new Uint8Array(body + 1024);
  let offset = 0;
  for (const part of parts) {
    tar.set(part, offset);
    offset += part.byteLength;
  }
  return tar;
}

describe("File Manager archives", () => {
  it("round-trips a nested binary folder through ZIP and rejects unsafe paths", async () => {
    const vfs = new MemoryVfs();
    expect((await vfs.mkdir("C:\\SRC")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\SRC\\SUB")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\DEST")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\SRC\\HELLO.TXT", "zip text")).ok).toBe(
      true,
    );
    const binary = new Uint8Array([0, 1, 2, 250, 251, 255]);
    expect((await vfs.writeBinary("C:\\SRC\\SUB\\DATA.BIN", binary)).ok).toBe(
      true,
    );

    const collected = await collectVfsArchive(vfs, "C:\\SRC");
    expect(collected.ok).toBe(true);
    if (!collected.ok) {
      return;
    }
    const zip = createZip(collected.value);
    const parsed = await parseArchive(zip, "bundle.zip");
    expect(parsed.format).toBe("zip");
    expect([...parsed.files.keys()].sort()).toEqual([
      "SRC/HELLO.TXT",
      "SRC/SUB/DATA.BIN",
    ]);
    const imported = await importArchiveToVfs(
      vfs,
      "C:\\DEST",
      zip,
      "bundle.zip",
    );
    expect(imported).toMatchObject({
      ok: true,
      value: { format: "zip", files: 2 },
    });
    expect(await vfs.readFile("C:\\DEST\\SRC\\HELLO.TXT")).toMatchObject({
      ok: true,
      value: "zip text",
    });
    const restored = await vfs.readBinary("C:\\DEST\\SRC\\SUB\\DATA.BIN");
    expect(restored.ok && Array.from(new Uint8Array(restored.value))).toEqual(
      Array.from(binary),
    );

    expect(isSafeArchivePath("../evil.txt")).toBe(false);
    expect(isSafeArchivePath("/absolute.txt")).toBe(false);
    expect(isSafeArchivePath("C:\\evil.txt")).toBe(false);
    expect(isSafeArchivePath("dir/../../evil.txt")).toBe(false);
    expect(isSafeArchivePath("dir/nested/OK.txt")).toBe(true);
  });

  it("imports nested TAR files and rejects traversal without writing", async () => {
    const vfs = new MemoryVfs();
    expect((await vfs.mkdir("C:\\DEST")).ok).toBe(true);
    const rejected = await importArchiveToVfs(
      vfs,
      "C:\\DEST",
      makeTar([{ name: "../EVIL.TXT", data: encodeUtf8("bad") }]),
      "evil.tar",
    );
    expect(rejected.ok).toBe(false);
    expect((await vfs.stat("C:\\EVIL.TXT")).ok).toBe(false);

    const binary = new Uint8Array([9, 8, 7, 0, 255]);
    const tar = makeTar([
      { name: "PACK/", type: "5" },
      { name: "PACK/READ.ME", data: encodeUtf8("from tar") },
      { name: "PACK/SUB/DATA.BIN", data: binary },
    ]);
    const imported = await importArchiveToVfs(vfs, "C:\\DEST", tar, "pack.tar");
    expect(imported).toMatchObject({
      ok: true,
      value: { format: "tar", files: 2 },
    });
    expect(await vfs.readFile("C:\\DEST\\PACK\\READ.ME")).toMatchObject({
      ok: true,
      value: "from tar",
    });
    const restored = await vfs.readBinary("C:\\DEST\\PACK\\SUB\\DATA.BIN");
    expect(restored.ok && Array.from(new Uint8Array(restored.value))).toEqual(
      Array.from(binary),
    );

    const duplicate = await importArchiveToVfs(
      vfs,
      "C:\\DEST",
      tar,
      "pack.tar",
    );
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) {
      expect(duplicate.error.code).toBe("E_ALREADY_EXISTS");
    }
  });
});
