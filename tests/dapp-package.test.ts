import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  DAPP_LIMITS,
  DappPackageError,
  isValidDappVersion,
  parseDappManifest,
  parseDappPackage,
  type DappManifest,
  type DappPackageErrorCode,
} from "../src/dapps";

const VALID_MANIFEST: DappManifest = {
  id: "notes-plus",
  version: "1.2.3",
  icon: "📝",
  permissions: ["storage", "vfs.read"],
  entry: "app/index.html",
};

const VALID_HTML = "<!doctype html><title>Notes</title><p>Hello</p>";

function syncErrorCode(run: () => unknown): DappPackageErrorCode | undefined {
  try {
    run();
  } catch (error) {
    if (error instanceof DappPackageError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

async function asyncErrorCode(
  promise: Promise<unknown>,
): Promise<DappPackageErrorCode | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DappPackageError) {
      return error.code;
    }
    throw error;
  }
  return undefined;
}

function jsonPackage(
  manifest: Record<string, unknown> = {},
  files: Record<string, unknown> = { [VALID_MANIFEST.entry]: VALID_HTML },
): string {
  return JSON.stringify({
    schema: "deskweb.dapp",
    version: 1,
    manifest: { ...VALID_MANIFEST, ...manifest },
    files,
  });
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipInput {
  name: string;
  data?: string | Uint8Array;
  method?: 0 | 8 | number;
  flags?: number;
  externalAttributes?: number;
  crc?: number;
  declaredSize?: number;
}

function makeZip(entries: ZipInput[]): Uint8Array {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data =
      typeof entry.data === "string"
        ? Buffer.from(entry.data, "utf8")
        : Buffer.from(entry.data ?? []);
    const method = entry.method ?? 8;
    const compressed = method === 8 ? deflateRawSync(data) : data;
    const flags = entry.flags ?? 0x0800;
    const checksum = entry.crc ?? crc32(data);
    const declaredSize = entry.declaredSize ?? data.length;
    const externalAttributes = entry.externalAttributes ?? 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(declaredSize, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, name, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(declaredSize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(externalAttributes >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, name);

    offset += local.length + name.length + compressed.length;
  }

  const central = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(central.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...localParts, central, eocd]));
}

function makeDappZip(
  manifest: object = VALID_MANIFEST,
  overrides: ZipInput[] = [],
): Uint8Array {
  return makeZip([
    { name: "manifest.json", data: JSON.stringify(manifest) },
    { name: VALID_MANIFEST.entry, data: VALID_HTML },
    ...overrides,
  ]);
}

describe(".dapp manifest validation", () => {
  it("accepts a minimal manifest and returns a defensive copy", () => {
    const input = {
      ...VALID_MANIFEST,
      title: "  Notes Plus  ",
      permissions: ["storage", "vfs.read"],
    };
    const parsed = parseDappManifest(input);
    expect(parsed).toEqual({ ...VALID_MANIFEST, title: "Notes Plus" });
    expect(parsed.permissions).not.toBe(input.permissions);
    expect(parsed.icon).toBe("📝");
  });

  it("accepts all whitelisted permissions, including an explicit network request", () => {
    const permissions = [
      "vfs.read",
      "vfs.write",
      "dialogs",
      "storage",
      "clipboard",
      "notifications",
      "network",
    ];
    expect(
      parseDappManifest({ ...VALID_MANIFEST, permissions }).permissions,
    ).toEqual(permissions);
    expect(
      parseDappManifest({ ...VALID_MANIFEST, permissions: [] }).permissions,
    ).toEqual([]);
  });

  it("accepts SemVer 2.0.0 pre-release and build metadata", () => {
    for (const version of [
      "0.0.0",
      "1.0.0-alpha",
      "1.2.3-beta.1+exp.sha.5114f85",
      "10.20.30-rc.1+20261224",
    ]) {
      expect(isValidDappVersion(version)).toBe(true);
      expect(parseDappManifest({ ...VALID_MANIFEST, version }).version).toBe(
        version,
      );
    }
  });

  it.each([
    ["1.0", "invalid-version"],
    ["v1.2.3", "invalid-version"],
    ["01.2.3", "invalid-version"],
    ["1.02.3", "invalid-version"],
    ["1.2.03", "invalid-version"],
    ["1.2.3-01", "invalid-version"],
    ["1.2.3+", "invalid-version"],
    ["1.2.3\n", "invalid-version"],
  ])("rejects invalid semantic version %j", (version, code) => {
    expect(isValidDappVersion(version)).toBe(false);
    expect(
      syncErrorCode(() => parseDappManifest({ ...VALID_MANIFEST, version })),
    ).toBe(code);
  });

  it.each([
    ["Empty", "invalid-id"],
    ["Bad Id", "invalid-id"],
    [".hidden", "invalid-id"],
    ["-leading", "invalid-id"],
    ["a/b", "invalid-id"],
    ["a".repeat(DAPP_LIMITS.idChars + 1), "invalid-id"],
    [42, "invalid-id"],
  ])("rejects invalid app id %j", (id, code) => {
    expect(
      syncErrorCode(() => parseDappManifest({ ...VALID_MANIFEST, id })),
    ).toBe(code);
  });

  it.each([
    "../app.html", // traversal
    "/app.html", // absolute
    "C:/app.html", // drive letter
    "app\\index.html", // backslash
    "./app.html", // dot segment
    "app/../index.html", // inner traversal
    "app//index.html", // empty segment
    "app/index.html/", // trailing slash
    "app/index.html.", // ambiguous trailing dot
    ".hidden/index.html", // hidden segment
    "app/index.html\u0000", // control character
    "app/%2e%2e/index.html", // percent-encoded traversal
    "a/b/c/d/e/f/g/h/i.html", // too deep
    `${"a".repeat(65)}/index.html`, // long segment
    "a".repeat(DAPP_LIMITS.pathChars + 1), // long path
  ])("rejects unsafe entry path %j", (entry) => {
    expect(
      syncErrorCode(() => parseDappManifest({ ...VALID_MANIFEST, entry })),
    ).toBe("invalid-entry");
  });

  it("rejects unknown manifest fields and malformed top-level values", () => {
    expect(
      syncErrorCode(() =>
        parseDappManifest({ ...VALID_MANIFEST, unexpected: true }),
      ),
    ).toBe("invalid-manifest");
    expect(syncErrorCode(() => parseDappManifest(null))).toBe(
      "invalid-manifest",
    );
    expect(syncErrorCode(() => parseDappManifest([]))).toBe("invalid-manifest");
  });

  it("rejects non-whitelisted, duplicate, oversized and non-array permissions", () => {
    const cases: Array<[unknown, DappPackageErrorCode]> = [
      [["shell.exec"], "invalid-permissions"],
      [["network", "network"], "invalid-permissions"],
      [["network", "vfs.read", "network"], "invalid-permissions"],
      [["vfs.read", 1], "invalid-permissions"],
      ["network", "invalid-permissions"],
      [
        Array.from({ length: DAPP_LIMITS.permissionCount + 1 }, (_, index) =>
          index % 2 === 0 ? "storage" : "dialogs",
        ),
        "limit-exceeded",
      ],
    ];
    for (const [permissions, code] of cases) {
      expect(
        syncErrorCode(() =>
          parseDappManifest({ ...VALID_MANIFEST, permissions }),
        ),
      ).toBe(code);
    }
  });

  it("rejects invalid icons and titles", () => {
    const cases: Array<[Record<string, unknown>, DappPackageErrorCode]> = [
      [{ icon: "" }, "invalid-icon"],
      [{ icon: "   " }, "invalid-icon"],
      [{ icon: "x".repeat(DAPP_LIMITS.iconChars + 1) }, "invalid-icon"],
      [{ icon: "data:text/html,<b>x</b>" }, "invalid-icon"],
      [{ icon: "https://example.test/icon.png" }, "invalid-icon"],
      [{ icon: "ok\nno" }, "invalid-icon"],
      [{ title: "" }, "invalid-title"],
      [{ title: "x".repeat(DAPP_LIMITS.titleChars + 1) }, "invalid-title"],
      [{ title: 123 }, "invalid-title"],
    ];
    for (const [patch, code] of cases) {
      expect(
        syncErrorCode(() => parseDappManifest({ ...VALID_MANIFEST, ...patch })),
      ).toBe(code);
    }
  });
});

describe(".dapp JSON container", () => {
  it("parses manifest and UTF-8/base64 payload files", async () => {
    const binary = new Uint8Array([0, 1, 2, 127, 128, 255]);
    const pkg = await parseDappPackage(
      jsonPackage(
        { ...VALID_MANIFEST, title: "Notes Plus" },
        {
          [VALID_MANIFEST.entry]: VALID_HTML,
          "assets/data.bin": {
            encoding: "base64",
            content: Buffer.from(binary).toString("base64"),
          },
          "assets/empty.txt": "",
        },
      ),
    );

    expect(pkg.format).toBe("json");
    expect(pkg.manifest).toEqual({ ...VALID_MANIFEST, title: "Notes Plus" });
    expect(new TextDecoder().decode(pkg.files.get("app/index.html"))).toBe(
      VALID_HTML,
    );
    expect(pkg.files.get("assets/data.bin")).toEqual(binary);
    expect(pkg.files.get("assets/empty.txt")?.byteLength).toBe(0);
    expect(pkg.files.has("manifest.json")).toBe(false);
  });

  it.each([
    [
      JSON.stringify({
        schema: "other",
        version: 1,
        manifest: VALID_MANIFEST,
        files: { [VALID_MANIFEST.entry]: VALID_HTML },
      }),
      "wrong-schema",
    ],
    [
      JSON.stringify({
        schema: "deskweb.dapp",
        version: 2,
        manifest: VALID_MANIFEST,
        files: { [VALID_MANIFEST.entry]: VALID_HTML },
      }),
      "wrong-schema",
    ],
    [
      JSON.stringify({
        schema: "deskweb.dapp",
        version: 1,
        manifest: VALID_MANIFEST,
        files: { [VALID_MANIFEST.entry]: VALID_HTML },
        extra: true,
      }),
      "wrong-schema",
    ],
    ["[]", "wrong-schema"],
  ])("rejects a JSON package with wrong root schema", async (text, code) => {
    expect(await asyncErrorCode(parseDappPackage(text))).toBe(code);
  });

  it("rejects invalid JSON, invalid UTF-8 and non-object file maps", async () => {
    expect(await asyncErrorCode(parseDappPackage("{broken"))).toBe(
      "invalid-json",
    );
    expect(
      await asyncErrorCode(parseDappPackage(new Uint8Array([0xc3, 0x28]))),
    ).toBe("invalid-json");
    const missingFiles = JSON.stringify({
      schema: "deskweb.dapp",
      version: 1,
      manifest: VALID_MANIFEST,
      files: [],
    });
    expect(await asyncErrorCode(parseDappPackage(missingFiles))).toBe(
      "invalid-files",
    );
  });

  it("rejects malformed and inconsistent file entries", async () => {
    const cases: Array<[Record<string, unknown>, DappPackageErrorCode]> = [
      [{ [VALID_MANIFEST.entry]: 42 }, "invalid-files"],
      [
        {
          [VALID_MANIFEST.entry]: { encoding: "hex", content: "00" },
        },
        "invalid-files",
      ],
      [
        {
          [VALID_MANIFEST.entry]: {
            encoding: "base64",
            content: "AA=",
            extra: true,
          },
        },
        "invalid-files",
      ],
      [
        {
          [VALID_MANIFEST.entry]: { encoding: "base64", content: "!!!!" },
        },
        "invalid-files",
      ],
      [
        { [VALID_MANIFEST.entry]: VALID_HTML, "manifest.json": "{}" },
        "invalid-files",
      ],
    ];
    for (const [files, code] of cases) {
      expect(
        await asyncErrorCode(parseDappPackage(jsonPackage({}, files))),
      ).toBe(code);
    }
  });

  it("rejects unsafe payload paths, missing entries and too many files", async () => {
    const unsafe = await parseDappPackage(
      jsonPackage(
        {},
        { [VALID_MANIFEST.entry]: VALID_HTML, "../evil.js": "x" },
      ),
    ).catch((error: unknown) => error);
    expect(unsafe).toMatchObject({ code: "invalid-path" });

    expect(
      await asyncErrorCode(
        parseDappPackage(jsonPackage({}, { "other.html": VALID_HTML })),
      ),
    ).toBe("missing-entry");

    const tooMany: Record<string, string> = {};
    for (let index = 0; index < DAPP_LIMITS.payloadFiles + 1; index += 1) {
      tooMany[`files/f${index}.txt`] = "x";
    }
    tooMany[VALID_MANIFEST.entry] = VALID_HTML;
    expect(
      await asyncErrorCode(parseDappPackage(jsonPackage({}, tooMany))),
    ).toBe("limit-exceeded");
  });

  it("enforces package, manifest and per-file byte limits", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(" ".repeat(DAPP_LIMITS.packageBytes + 1)),
      ),
    ).toBe("limit-exceeded");

    const hugeManifest = jsonPackage({
      ...VALID_MANIFEST,
      padding: "x".repeat(DAPP_LIMITS.manifestBytes + 1),
    });
    expect(await asyncErrorCode(parseDappPackage(hugeManifest))).toBe(
      "limit-exceeded",
    );

    const hugeFile = jsonPackage(
      {},
      { [VALID_MANIFEST.entry]: "x".repeat(DAPP_LIMITS.fileBytes + 1) },
    );
    expect(await asyncErrorCode(parseDappPackage(hugeFile))).toBe(
      "limit-exceeded",
    );

    const hugeBase64 = {
      encoding: "base64",
      content: Buffer.alloc(DAPP_LIMITS.fileBytes + 1).toString("base64"),
    };
    expect(
      await asyncErrorCode(
        parseDappPackage(
          jsonPackage({}, { [VALID_MANIFEST.entry]: hugeBase64 }),
        ),
      ),
    ).toBe("limit-exceeded");
  });
});

describe.each([0, 8])(".dapp ZIP container (method %i)", (method) => {
  it("parses manifest, text and binary payloads and ignores directory entries", async () => {
    const binary = new Uint8Array([0, 9, 200, 255]);
    const zip = makeZip([
      { name: "app/", data: "", method: 0 },
      {
        name: "manifest.json",
        data: JSON.stringify(VALID_MANIFEST),
        method: 8,
      },
      { name: VALID_MANIFEST.entry, data: VALID_HTML, method },
      { name: "assets/data.bin", data: binary, method },
    ]);
    const pkg = await parseDappPackage(zip);
    expect(pkg.format).toBe("zip");
    expect(pkg.manifest).toEqual(VALID_MANIFEST);
    expect(new TextDecoder().decode(pkg.files.get(VALID_MANIFEST.entry))).toBe(
      VALID_HTML,
    );
    expect(pkg.files.get("assets/data.bin")).toEqual(binary);
    expect(pkg.files.has("app/")).toBe(false);
    expect(pkg.files.has("manifest.json")).toBe(false);
  });
});

describe(".dapp ZIP validation", () => {
  it("accepts an ArrayBuffer or a Uint8Array view with a byte offset", async () => {
    const zip = makeDappZip();
    expect(
      (await parseDappPackage(zip.buffer.slice(0) as ArrayBuffer)).format,
    ).toBe("zip");

    const padded = new Uint8Array(zip.byteLength + 7);
    padded.set(zip, 3);
    const view = padded.subarray(3, 3 + zip.byteLength);
    const parsed = await parseDappPackage(view);
    expect(parsed.manifest.id).toBe(VALID_MANIFEST.id);
  });

  it("rejects a missing or invalid manifest inside ZIP", async () => {
    const zip = makeZip([{ name: VALID_MANIFEST.entry, data: VALID_HTML }]);
    expect(await asyncErrorCode(parseDappPackage(zip))).toBe(
      "missing-manifest",
    );

    const badId = makeDappZip({ ...VALID_MANIFEST, id: "Bad Id" });
    expect(await asyncErrorCode(parseDappPackage(badId))).toBe("invalid-id");
  });

  it("rejects unsafe, duplicate and non-regular ZIP entries", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [{ name: "../evil.html", data: "x" }]),
        ),
      ),
    ).toBe("invalid-path");
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [{ name: "app\\evil.html", data: "x" }]),
        ),
      ),
    ).toBe("invalid-path");
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            { name: VALID_MANIFEST.entry, data: "duplicate" },
          ]),
        ),
      ),
    ).toBe("duplicate-file");
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            {
              name: "assets/link",
              data: "../index.html",
              externalAttributes: (0o120777 << 16) >>> 0,
            },
          ]),
        ),
      ),
    ).toBe("invalid-archive");
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            { name: "app/", data: "not empty", method: 0 },
          ]),
        ),
      ),
    ).toBe("invalid-archive");
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [{ name: "../", data: "", method: 0 }]),
        ),
      ),
    ).toBe("invalid-path");
  });

  it("rejects encrypted entries and unsupported compression methods", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            { name: "assets/encrypted.txt", data: "secret", flags: 0x0801 },
          ]),
        ),
      ),
    ).toBe("invalid-archive");
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            { name: "assets/odd.txt", data: "x", method: 12 },
          ]),
        ),
      ),
    ).toBe("unsupported-compression");
  });

  it("rejects a CRC mismatch and truncated or malformed archives", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            { name: "assets/corrupt.txt", data: "original", crc: 0x12345678 },
          ]),
        ),
      ),
    ).toBe("checksum-mismatch");

    const zip = makeDappZip();
    expect(
      await asyncErrorCode(parseDappPackage(zip.slice(0, zip.length - 12))),
    ).toBe("invalid-archive");
    expect(
      await asyncErrorCode(parseDappPackage(new Uint8Array([0x50, 0x4b]))),
    ).toBe("invalid-archive");
  });

  it("rejects entries that expand beyond their declared size", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            {
              name: "assets/lied.txt",
              data: "this is longer than the declared size",
              declaredSize: 4,
            },
          ]),
        ),
      ),
    ).toBe("invalid-archive");
  });

  it("enforces per-file and total unpacked size limits before extraction", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(
          makeDappZip(VALID_MANIFEST, [
            {
              name: "assets/huge.txt",
              data: "x",
              declaredSize: DAPP_LIMITS.fileBytes + 1,
            },
          ]),
        ),
      ),
    ).toBe("limit-exceeded");

    const declared = 900_000;
    const many = Array.from({ length: 5 }, (_, index) => ({
      name: `assets/part-${index}.txt`,
      data: "x",
      declaredSize: declared,
    }));
    expect(declared * many.length).toBeGreaterThan(DAPP_LIMITS.unpackedBytes);
    expect(
      await asyncErrorCode(parseDappPackage(makeDappZip(VALID_MANIFEST, many))),
    ).toBe("limit-exceeded");
  });

  it("rejects packages and inputs outside the accepted shape", async () => {
    expect(
      await asyncErrorCode(
        parseDappPackage(new Uint8Array(DAPP_LIMITS.packageBytes + 1)),
      ),
    ).toBe("limit-exceeded");
    expect(
      await asyncErrorCode(
        parseDappPackage({ bytes: [] } as unknown as Uint8Array),
      ),
    ).toBe("invalid-input");
  });
});
