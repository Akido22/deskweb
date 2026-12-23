import { beforeEach, describe, expect, it } from "vitest";
import { MemoryVfs } from "../src/vfs";
import { restoreVfsFromBackup } from "../src/settings/backup";
import { SystemNoticeBanner } from "../src/pwa/notices";

async function read(vfs: MemoryVfs, path: string): Promise<string | null> {
  const result = await vfs.readFile(path);
  return result.ok ? result.value : null;
}

beforeEach(() => {
  localStorage.clear();
  document.body.replaceChildren();
});

describe("backup and restore round-trip", () => {
  it("replaces the filesystem with the backup content and keeps it recoverable", async () => {
    const vfs = new MemoryVfs();
    expect((await vfs.writeFile("C:\\ALPHA.TXT", "alpha")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\DIR")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\DIR\\BETA.TXT", "beta")).ok).toBe(true);

    const exported = await vfs.exportJson();
    expect(exported.ok).toBe(true);
    const backup = exported.ok ? exported.value : "";

    expect((await vfs.writeFile("C:\\ALPHA.TXT", "changed")).ok).toBe(true);
    expect((await vfs.writeFile("C:\\EXTRA.TXT", "extra")).ok).toBe(true);

    const restored = await restoreVfsFromBackup(vfs, backup);
    expect(restored.ok).toBe(true);
    expect(await read(vfs, "C:\\ALPHA.TXT")).toBe("alpha");
    expect(await read(vfs, "C:\\DIR\\BETA.TXT")).toBe("beta");
    expect((await vfs.stat("C:\\EXTRA.TXT")).ok).toBe(false);
  });

  it("rejects a corrupted backup and keeps the current filesystem intact", async () => {
    const vfs = new MemoryVfs();
    expect((await vfs.writeFile("C:\\KEEP.TXT", "safe")).ok).toBe(true);

    const restored = await restoreVfsFromBackup(vfs, "{ not valid json");
    expect(restored.ok).toBe(false);
    expect(await read(vfs, "C:\\KEEP.TXT")).toBe("safe");
  });
});

describe("SystemNoticeBanner", () => {
  it("shows a persistent alert with a dismiss control", () => {
    const banner = new SystemNoticeBanner(document);
    document.body.append(banner.element);
    expect(banner.element.hidden).toBe(true);
    expect(banner.element.getAttribute("role")).toBe("alert");
    expect(banner.element.getAttribute("aria-live")).toBe("assertive");

    banner.showKey("storage.persistFailed");
    expect(banner.element.hidden).toBe(false);
    expect(banner.element.textContent).toContain("Storage is full");

    banner.element
      .querySelector<HTMLButtonElement>(".system-notice-dismiss")
      ?.click();
    expect(banner.element.hidden).toBe(true);

    banner.dispose();
    expect(banner.element.isConnected).toBe(false);
  });
});
