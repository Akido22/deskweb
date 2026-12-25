import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chooseHostFolder,
  hostFolderPath,
  hostPermissionMode,
  supportsHostFolders,
} from "../src/vfs/host-folder";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("host folder feature gate", () => {
  it("reports a missing picker without throwing and maps nested folder paths", async () => {
    vi.stubGlobal("showDirectoryPicker", undefined);
    expect(supportsHostFolders()).toBe(false);
    await expect(chooseHostFolder("read")).resolves.toEqual({
      ok: false,
      error: "unsupported",
    });

    expect(hostPermissionMode("read")).toBe("read");
    expect(hostPermissionMode("readwrite")).toBe("readwrite");
    expect(hostFolderPath("Projects", [])).toBe("Projects");
    expect(hostFolderPath("Projects", ["Docs", "DeskWeb"])).toBe(
      "Projects\\Docs\\DeskWeb",
    );
    expect(hostFolderPath("Projects", ["", ".", "..", "Docs"])).toBe(
      "Projects\\Docs",
    );

    vi.stubGlobal(
      "showDirectoryPicker",
      vi.fn(async () => {
        throw new DOMException("cancelled", "AbortError");
      }),
    );
    expect(supportsHostFolders()).toBe(true);
    await expect(chooseHostFolder("readwrite")).resolves.toEqual({
      ok: false,
      error: "cancelled",
    });
  });
});
