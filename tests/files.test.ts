import { beforeEach, describe, expect, it } from "vitest";
import { registerApps } from "../src/apps";
import { AppRegistryImpl } from "../src/kernel/apps";
import { createAppServices } from "../src/kernel/services";
import {
  clearFileClipboard,
  getFileClipboard,
  resetFileClipboard,
} from "../src/kernel/file-clipboard";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";

class TestIO implements TerminalIO {
  output = "";
  write(text: string): void {
    this.output += text;
  }
  writeLine(text: string): void {
    this.output += `${text}\n`;
  }
  clear(): void {
    this.output = "";
  }
  onLine(): void {
    // The shell is driven through executeLine in these tests.
  }
}

function createShell(): { shell: Shell; vfs: MemoryVfs; io: TestIO } {
  const vfs = new MemoryVfs();
  const io = new TestIO();
  const apps = new AppRegistryImpl();
  registerApps(apps);
  const shell = new Shell({ vfs, io, apps, mode: "windowed" });
  return { shell, vfs, io };
}

describe("shared file clipboard", () => {
  beforeEach(() => {
    resetFileClipboard();
    localStorage.clear();
    document.body.replaceChildren();
  });

  it("copies and cuts from the shell and pastes into another directory", async () => {
    const { shell, vfs } = createShell();
    await vfs.mkdir("C:\\DEST");
    await vfs.writeFile("C:\\ONE.TXT", "one");

    await shell.executeLine("clip copy C:\\ONE.TXT");
    expect(getFileClipboard()).toMatchObject({
      mode: "copy",
      path: "c:\\one.txt",
      name: "ONE.TXT",
    });

    await shell.executeLine("paste C:\\DEST");
    expect(await vfs.readFile("C:\\DEST\\ONE.TXT")).toEqual({
      ok: true,
      value: "one",
    });
    // Copy keeps the clipboard entry.
    expect(getFileClipboard()?.mode).toBe("copy");

    await shell.executeLine("clip cut C:\\ONE.TXT");
    await shell.executeLine("paste C:\\DEST");
    expect(await vfs.stat("C:\\ONE.TXT")).toMatchObject({ ok: false });
    expect(getFileClipboard()).toBeNull();
  });

  it("reports an empty clipboard", async () => {
    const { shell, io } = createShell();
    await shell.executeLine("paste");
    expect(io.output).toContain("Clipboard is empty");
    await shell.executeLine("clip");
    expect(io.output).toContain("Clipboard is empty");
  });

  it("shares the File Manager clipboard with the shell", async () => {
    const { shell, vfs } = createShell();
    await vfs.writeFile("C:\\SHARED.TXT", "shared");
    const apps = new AppRegistryImpl();
    registerApps(apps);
    const definition = apps.get("fm");
    const shellHandle = {
      id: "win-1",
      setTitle: () => undefined,
      close: () => undefined,
      minimize: () => undefined,
      maximize: () => undefined,
      restore: () => undefined,
      focus: () => undefined,
      getSize: () => ({ w: 600, h: 400 }),
    };
    if (!definition) {
      throw new Error("File Manager is not registered");
    }
    const instance = definition.create({
      vfs,
      shell,
      apps,
      window: shellHandle,
      ...createAppServices("fm", { storage: localStorage }),
    });
    document.body.append(instance.root);
    await new Promise((resolve) => setTimeout(resolve, 0));
    instance.root
      .querySelector<HTMLButtonElement>('.fm-entry[data-name="SHARED.TXT"]')
      ?.click();
    instance.root.querySelector<HTMLButtonElement>(".fm-copy")?.click();
    expect(getFileClipboard()).toMatchObject({
      mode: "copy",
      path: "c:\\shared.txt",
    });

    await shell.executeLine("paste C:\\DESKWEB");
    expect(await vfs.readFile("C:\\DESKWEB\\SHARED.TXT")).toEqual({
      ok: true,
      value: "shared",
    });
    // Clearing from the shell updates the File Manager clipboard subscription.
    clearFileClipboard();
    expect(
      instance.root.querySelector<HTMLButtonElement>(".fm-paste")?.disabled,
    ).toBe(true);
    instance.dispose?.();
    instance.root.remove();
  });
});
