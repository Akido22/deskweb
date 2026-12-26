import { describe, expect, it } from "vitest";
import { MemoryVfs } from "../src/vfs";
import { decodeBase64 } from "../src/vfs/binary";
import {
  HISTORY_VERSION_LIMIT,
  listAllFileVersions,
  listFileVersions,
  restoreFileVersion,
  type FileVersion,
} from "../src/vfs/history";

function versionBytes(version: FileVersion): Uint8Array {
  const bytes = decodeBase64(version.data);
  if (!bytes) {
    throw new Error("Version data is not valid base64");
  }
  return bytes;
}

describe("VFS file version history", () => {
  it("keeps the newest ten binary versions and records deletion", async () => {
    const vfs = new MemoryVfs();
    const path = "C:\\DATA.BIN";
    expect(
      (
        await vfs.writeBinary(path, new Uint8Array([0]), {
          mime: "application/x-test",
        })
      ).ok,
    ).toBe(true);
    for (let index = 1; index <= 12; index += 1) {
      expect(
        (
          await vfs.writeBinary(
            path,
            new Uint8Array([index, 255 - index, index ^ 0xaa]),
            {
              mime: "application/x-test",
            },
          )
        ).ok,
      ).toBe(true);
    }

    let versions = await listFileVersions(vfs, path);
    expect(versions).toHaveLength(HISTORY_VERSION_LIMIT);
    expect(
      versions.map((version) => Array.from(versionBytes(version))),
    ).toEqual(
      Array.from({ length: HISTORY_VERSION_LIMIT }, (_, offset) => {
        const value = 11 - offset;
        return [value, 255 - value, value ^ 0xaa];
      }),
    );
    expect(versions.every((version) => version.reason === "overwrite")).toBe(
      true,
    );
    const root = await vfs.ls("C:\\");
    expect(root.ok && root.value.map((entry) => entry.name)).not.toContain(
      ".deskweb-versions",
    );

    expect((await vfs.rm(path)).ok).toBe(true);
    versions = await listFileVersions(vfs, path);
    expect(versions).toHaveLength(HISTORY_VERSION_LIMIT);
    expect(versions[0]?.reason).toBe("delete");
    expect(Array.from(versionBytes(versions[0] as FileVersion))).toEqual([
      12,
      243,
      12 ^ 0xaa,
    ]);
    expect(await vfs.exists(path)).toMatchObject({ ok: true, value: false });
  });

  it("restores saved bytes as a new overwrite version", async () => {
    const vfs = new MemoryVfs();
    const path = "C:\\NOTE.TXT";
    expect((await vfs.writeFile(path, "old")).ok).toBe(true);
    expect((await vfs.writeFile(path, "current")).ok).toBe(true);
    let versions = await listFileVersions(vfs, path);
    expect(versions).toHaveLength(1);
    const oldVersion = versions[0] as FileVersion;
    expect(new TextDecoder().decode(versionBytes(oldVersion))).toBe("old");

    expect((await restoreFileVersion(vfs, oldVersion.id)).ok).toBe(true);
    expect(await vfs.readFile(path)).toMatchObject({ ok: true, value: "old" });
    versions = await listFileVersions(vfs, path);
    expect(versions).toHaveLength(2);
    expect(versions[0]?.reason).toBe("overwrite");
    expect(
      new TextDecoder().decode(versionBytes(versions[0] as FileVersion)),
    ).toBe("current");
    expect(
      new TextDecoder().decode(versionBytes(versions[1] as FileVersion)),
    ).toBe("old");
    expect(await listAllFileVersions(vfs)).toHaveLength(2);
  });
});
