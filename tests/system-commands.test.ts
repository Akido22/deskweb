import { beforeEach, describe, expect, it } from "vitest";
import {
  AppRegistryImpl,
  type AppDefinition,
  type SystemApi,
  type SystemWindow,
} from "../src/kernel/apps";
import {
  APP_OPEN_EVENT,
  FILE_OPEN_EVENT,
  POWER_OFF_EVENT,
  kernelBus,
} from "../src/kernel/bus";
import { RELOAD_REQUEST_EVENT } from "../src/settings/store";
import { commands } from "../src/shell/commands";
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
    // Input is driven through executeLine in these tests.
  }

  onKey(): void {
    // Keyboard handling is covered by shell.test.ts.
  }
}

const notepadDefinition: AppDefinition = {
  id: "notepad",
  title: "Notepad",
  icon: "N",
  defaultSize: { w: 400, h: 300 },
  create: () => ({ root: document.createElement("div") }),
};

const fileManagerDefinition: AppDefinition = {
  id: "fm",
  title: "File Manager",
  icon: "F",
  defaultSize: { w: 520, h: 360 },
  create: () => ({ root: document.createElement("div") }),
};

interface SystemStub {
  system: SystemApi;
  remaining: () => SystemWindow[];
}

function createSystemStub(initial: SystemWindow[]): SystemStub {
  let windows = [...initial];
  return {
    system: {
      listWindows: () => windows,
      closeWindow: (windowId: string) => {
        windows = windows.filter((windowInfo) => windowInfo.id !== windowId);
      },
    },
    remaining: () => windows,
  };
}

function makeShell(system?: SystemApi) {
  const io = new TestIO();
  const vfs = new MemoryVfs();
  const apps = new AppRegistryImpl();
  apps.register(notepadDefinition);
  apps.register(fileManagerDefinition);
  const shell = new Shell({ vfs, io, apps, system });
  return { shell, io, vfs, apps };
}

function windowInfo(
  id: string,
  appId: string,
  title: string,
  flags: Partial<
    Pick<SystemWindow, "focused" | "minimized" | "maximized">
  > = {},
): SystemWindow {
  return {
    id,
    appId,
    title,
    focused: flags.focused ?? false,
    minimized: flags.minimized ?? false,
    maximized: flags.maximized ?? false,
  };
}

beforeEach(() => {
  localStorage.clear();
});

describe("system commands", () => {
  it("lists and kills windows through SystemApi and opens targets via bus events", async () => {
    const stub = createSystemStub([
      windowInfo("win-1", "terminal", "Terminal", { focused: true }),
      windowInfo("win-2", "notepad", "Notes", { minimized: true }),
      windowInfo("win-3", "notepad", "Draft"),
    ]);
    const { shell, io, vfs } = makeShell(stub.system);
    expect("tasklist" in commands && "start" in commands).toBe(true);
    await vfs.writeFile("C:\\NOTE.TXT", "hello");

    const opened: unknown[] = [];
    const files: unknown[] = [];
    const powerOffs: unknown[] = [];
    let reloads = 0;
    const offApp = kernelBus.on(APP_OPEN_EVENT, (payload) =>
      opened.push(payload),
    );
    const offFile = kernelBus.on(FILE_OPEN_EVENT, (payload) =>
      files.push(payload),
    );
    const offPower = kernelBus.on(POWER_OFF_EVENT, (payload) =>
      powerOffs.push(payload),
    );
    const onReload = (): void => {
      reloads += 1;
    };
    window.addEventListener(RELOAD_REQUEST_EVENT, onReload);
    try {
      await shell.executeLine("tasklist");
      expect(io.output).toContain("Open windows (3):");
      expect(io.output).toContain("win-1");
      expect(io.output).toContain("focused");
      expect(io.output).toContain("minimized");
      expect(io.output).toContain("Notes");

      // ps is a registry alias for tasklist; which reports it as such.
      io.output = "";
      await shell.executeLine("ps");
      expect(io.output).toContain("Open windows (3):");
      io.output = "";
      await shell.executeLine("which ps");
      expect(io.output).toContain("ps: alias for tasklist");

      io.output = "";
      await shell.executeLine("taskkill win-2");
      expect(io.output).toContain("Closed window win-2 (notepad): Notes");
      expect(stub.remaining().map((windowInfo) => windowInfo.id)).toEqual([
        "win-1",
        "win-3",
      ]);

      io.output = "";
      await shell.executeLine("taskkill nope");
      expect(io.output).toContain("No running task matches: nope");

      // An application id closes every window of that application.
      io.output = "";
      await shell.executeLine("taskkill notepad");
      expect(io.output).toContain("Closed window win-3 (notepad): Draft");
      expect(stub.remaining().map((windowInfo) => windowInfo.id)).toEqual([
        "win-1",
      ]);

      // start/open: files use associations via FILE_OPEN_EVENT, apps via APP_OPEN_EVENT.
      await shell.executeLine("start NOTE.TXT");
      expect(files).toEqual([{ path: "c:\\note.txt" }]);
      await shell.executeLine("open notepad");
      expect(opened.at(-1)).toEqual({ appId: "notepad", args: [] });
      await shell.executeLine("start notepad draft.txt");
      expect(opened.at(-1)).toEqual({ appId: "notepad", args: ["draft.txt"] });
      await shell.executeLine("start C:\\");
      expect(opened.at(-1)).toEqual({ appId: "fm", args: ["c:\\"] });
      io.output = "";
      await shell.executeLine("start MISSING");
      expect(io.output).toContain("Unknown application or file: MISSING");

      // shutdown and reboot reuse the existing host events.
      io.output = "";
      await shell.executeLine("shutdown");
      expect(io.output).toContain("Shutting down DeskWeb...");
      expect(powerOffs).toHaveLength(1);
      io.output = "";
      await shell.executeLine("reboot");
      expect(io.output).toContain("Restarting DeskWeb...");
      expect(reloads).toBe(1);
    } finally {
      offApp();
      offFile();
      offPower();
      window.removeEventListener(RELOAD_REQUEST_EVENT, onReload);
    }
  });

  it("counts VFS usage for df and degrades clearly without SystemApi", async () => {
    const { shell, io, vfs } = makeShell();
    await shell.executeLine("tasklist");
    expect(io.output).toContain("System services are unavailable.");
    io.output = "";
    await shell.executeLine("taskkill win-1");
    expect(io.output).toContain("System services are unavailable.");

    const usage = (): { files: number; folders: number; bytes: number } => {
      const match = (pattern: RegExp): number =>
        Number(/(\d+)/.exec(pattern.exec(io.output)?.[0] ?? "")?.[1] ?? NaN);
      return {
        files: match(/Files:\s+\d+/),
        folders: match(/Folders:\s+\d+/),
        bytes: match(/Used:\s+\d+/),
      };
    };
    io.output = "";
    await shell.executeLine("df");
    const before = usage();
    expect(io.output).toContain("Drive C: DeskWeb VFS");
    expect(io.output).toContain("Node limit: 1000");

    await vfs.mkdir("C:\\DF");
    await vfs.mkdir("C:\\DF\\SUB");
    await vfs.writeFile("C:\\DF\\A.TXT", "hello");
    await vfs.writeFile("C:\\DF\\B.TXT", "world!");
    await vfs.writeFile("C:\\DF\\SUB\\C.TXT", "xyz");
    io.output = "";
    await shell.executeLine("df");
    const after = usage();
    expect(after.files - before.files).toBe(3);
    expect(after.folders - before.folders).toBe(2);
    expect(after.bytes - before.bytes).toBe(14);

    io.output = "";
    await shell.executeLine("systeminfo");
    expect(io.output).toContain("DeskWeb 1.5.0 «Amber» — system information");
    expect(io.output).toContain("Platform:");
    expect(io.output).toContain("Browser:");
    io.output = "";
    await shell.executeLine("mem");
    expect(io.output).toMatch(
      /Memory information is not available|DeskWeb memory/,
    );
  });
});
