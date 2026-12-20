import { beforeEach, describe, expect, it } from "vitest";
import {
  AppRegistryImpl,
  type AppDefinition,
} from "../src/kernel/apps";
import {
  APP_OPEN_EVENT,
  POWER_OFF_EVENT,
  kernelBus,
} from "../src/kernel/bus";
import { CommandHistory } from "../src/shell/history";
import {
  Shell,
  type ShellMode,
} from "../src/shell/shell";
import type { KeyEvent, TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";

class TestIO implements TerminalIO {
  output = "";
  input = "";
  promptRefreshes = 0;
  private readonly lineHandlers: Array<(line: string) => void> = [];
  private readonly keyHandlers: Array<(event: KeyEvent) => void> = [];

  write(text: string): void {
    this.output += text;
  }

  writeLine(text: string): void {
    this.output += `${text}\n`;
  }

  clear(): void {
    this.output = "";
  }

  onLine(handler: (line: string) => void): void {
    this.lineHandlers.push(handler);
  }

  offLine(handler: (line: string) => void): void {
    const index = this.lineHandlers.indexOf(handler);
    if (index >= 0) {
      this.lineHandlers.splice(index, 1);
    }
  }

  onKey(handler: (event: KeyEvent) => void): void {
    this.keyHandlers.push(handler);
  }

  offKey(handler: (event: KeyEvent) => void): void {
    const index = this.keyHandlers.indexOf(handler);
    if (index >= 0) {
      this.keyHandlers.splice(index, 1);
    }
  }

  getInputLine(): string {
    return this.input;
  }

  setInputLine(text: string): void {
    this.input = text;
  }

  refreshPrompt(): void {
    this.promptRefreshes += 1;
  }

  emitKey(key: string): void {
    const event: KeyEvent = {
      key,
      preventDefault: () => undefined,
    };
    for (const handler of Array.from(this.keyHandlers)) {
      handler(event);
    }
  }
}

interface HarnessOptions {
  cwd?: string;
  mode?: ShellMode;
  apps?: AppRegistryImpl;
  history?: CommandHistory;
  onWin?: () => void;
  onExit?: () => void;
}

interface Harness {
  shell: Shell;
  io: TestIO;
  vfs: MemoryVfs;
  apps: AppRegistryImpl;
}

function makeHarness(options: HarnessOptions = {}): Harness {
  const io = new TestIO();
  const vfs = new MemoryVfs();
  const apps = options.apps ?? new AppRegistryImpl();
  const shell = new Shell({
    vfs,
    io,
    apps,
    cwd: options.cwd,
    mode: options.mode,
    history: options.history,
    requestWinMode: options.onWin,
    requestExit: options.onExit,
  });
  return { shell, io, vfs, apps };
}

const notepadDefinition: AppDefinition = {
  id: "notepad",
  title: "Notepad",
  icon: "N",
  defaultSize: { w: 400, h: 300 },
  singleton: true,
  create: () => ({ root: document.createElement("div") }),
};

beforeEach(() => {
  localStorage.clear();
});

describe("Shell commands", () => {
  it("ver prints the current version", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("ver");
    expect(io.output).toContain("DeskWeb 0.8.0 «Beige»");
  });

  it("dir on an empty directory prints headers and . / ..", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("mkdir EMPTY");
    await shell.executeLine("cd EMPTY");
    io.clear();
    await shell.executeLine("dir");
    expect(io.output).toContain("Directory of C:\\EMPTY");
    expect(io.output).toContain("<DIR>    .");
    expect(io.output).toContain("<DIR>    ..");
    expect(io.output).toContain("0 file(s)");
  });

  it("cd changes cwd and cd .. returns to the parent", async () => {
    const { shell } = makeHarness();
    await shell.executeLine("cd DESKWEB");
    expect(shell.context.cwd).toBe("c:\\deskweb");
    await shell.executeLine("cd ..");
    expect(shell.context.cwd).toBe("c:\\");
  });

  it("cd .. from root reports an error and keeps cwd unchanged", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("cd ..");
    expect(io.output).toContain("Cannot go above root");
    expect(shell.context.cwd).toBe("c:\\");
  });

  it("mkdir creates a directory visible in dir", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("mkdir test");
    io.clear();
    await shell.executeLine("dir");
    expect(io.output).toContain("test");
  });

  it("echo with redirect creates a file and type prints it", async () => {
    const { shell, io, vfs } = makeHarness();
    await shell.executeLine("echo hi > a.txt");
    const content = await vfs.readFile("C:\\a.txt");
    expect(content).toEqual({ ok: true, value: "hi" });

    io.clear();
    await shell.executeLine("type a.txt");
    expect(io.output).toContain("hi");
  });

  it("del removes a file", async () => {
    const { shell, vfs } = makeHarness();
    await shell.executeLine("echo hi > a.txt");
    await shell.executeLine("del a.txt");
    expect((await vfs.stat("C:\\a.txt")).ok).toBe(false);
  });

  it("del refuses a directory", async () => {
    const { shell, io, vfs } = makeHarness();
    await shell.executeLine("del DESKWEB");
    expect(io.output).toContain("Is a directory: c:\\deskweb");
    expect((await vfs.stat("C:\\DESKWEB")).ok).toBe(true);
  });

  it("copy and move operate on files", async () => {
    const { shell, vfs } = makeHarness();
    await shell.executeLine("echo data > a.txt");
    await shell.executeLine("copy a.txt b.txt");
    await shell.executeLine("move b.txt c.txt");
    expect(await vfs.readFile("C:\\a.txt")).toEqual({ ok: true, value: "data" });
    expect(await vfs.readFile("C:\\b.txt")).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "E_NOT_FOUND" }),
    });
    expect(await vfs.readFile("C:\\c.txt")).toEqual({ ok: true, value: "data" });
  });

  it("run notepad in fullscreen explains that GUI mode is required", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("run notepad");
    expect(io.output).toContain(
      "Application can only run in GUI mode. Type 'win' first.",
    );
  });

  it("run unknown reports an unknown application", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("run unknown");
    expect(io.output).toContain("Unknown application: unknown");
  });

  it("run in windowed mode requests the app from the registry", async () => {
    const apps = new AppRegistryImpl();
    apps.register(notepadDefinition);
    const { shell } = makeHarness({ apps, mode: "windowed" });
    const received: unknown[] = [];
    const off = kernelBus.on(APP_OPEN_EVENT, (payload) => {
      received.push(payload);
    });
    try {
      await shell.executeLine("run notepad");
      expect(received).toEqual([{ appId: "notepad", args: [] }]);
    } finally {
      off();
    }
  });

  it("redirect failure keeps stdout and reports the VFS code", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("echo hi > DESKWEB");
    expect(io.output).toContain("hi");
    expect(io.output).toContain("Cannot write to DESKWEB: E_IS_A_DIR");
  });

  it("missing arguments produce a usage message", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("type");
    expect(io.output).toContain("Usage: type <file>");
  });

  it("unknown commands report an error and continue the chain", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("nope; ver");
    expect(io.output).toContain("Bad command or file name: nope");
    expect(io.output).toContain("DeskWeb 0.8.0 «Beige»");
  });

  it("win and windowed exit invoke their callbacks", async () => {
    let wins = 0;
    let exits = 0;
    const { shell } = makeHarness({
      mode: "windowed",
      onWin: () => {
        wins += 1;
      },
      onExit: () => {
        exits += 1;
      },
    });
    await shell.executeLine("win");
    await shell.executeLine("exit");
    expect(wins).toBe(1);
    expect(exits).toBe(1);
  });

  it("fullscreen exit requests a power-off", async () => {
    const { shell, io } = makeHarness();
    let powerOffs = 0;
    const off = kernelBus.on(POWER_OFF_EVENT, () => {
      powerOffs += 1;
    });
    try {
      await shell.executeLine("exit");
      expect(io.output).toContain("Shutting down DeskWeb...");
      expect(powerOffs).toBe(1);
    } finally {
      off();
    }
  });

  it("exportfs and importfs round-trip the VFS", async () => {
    const { shell, vfs } = makeHarness();
    await shell.executeLine("mkdir BACKUP");
    await shell.executeLine("echo saved > BACKUP\\note.txt");
    await shell.executeLine("exportfs dump.json");
    expect((await vfs.stat("C:\\dump.json")).ok).toBe(true);

    await shell.executeLine("del BACKUP\\note.txt");
    expect((await vfs.stat("C:\\BACKUP\\note.txt")).ok).toBe(false);

    await shell.executeLine("importfs dump.json");
    expect(await vfs.readFile("C:\\BACKUP\\note.txt")).toEqual({
      ok: true,
      value: "saved",
    });
  });
});

describe("Shell input features", () => {
  it("ArrowUp walks history backwards and ArrowDown forwards", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("ver");
    await shell.executeLine("dir");
    await shell.executeLine("about");
    shell.start({ mode: "fullscreen" });
    io.setInputLine("");

    io.emitKey("ArrowUp");
    expect(io.input).toBe("about");
    io.emitKey("ArrowUp");
    expect(io.input).toBe("dir");
    io.emitKey("ArrowUp");
    expect(io.input).toBe("ver");
    io.emitKey("ArrowUp");
    expect(io.input).toBe("ver");

    io.emitKey("ArrowDown");
    expect(io.input).toBe("dir");
    io.emitKey("ArrowDown");
    expect(io.input).toBe("about");
    io.emitKey("ArrowDown");
    expect(io.input).toBe("");
  });

  it("does not add empty or unparsable lines to history", async () => {
    const { shell } = makeHarness();
    await shell.executeLine("   ");
    await shell.executeLine('echo "unclosed');
    expect(shell.context.history.entries()).toEqual([]);
  });

  it("completes a unique command name and appends a space", async () => {
    const { shell } = makeHarness();
    expect(await shell.completeLine("ve")).toBe("ver ");
  });

  it("prints multiple command matches and keeps the typed prefix", async () => {
    const { shell, io } = makeHarness();
    const line = await shell.completeLine("c");
    expect(line).toBe("c");
    expect(io.output).toContain("cd  cls  copy");
  });

  it("completes a unique path relative to cwd", async () => {
    const { shell } = makeHarness();
    expect(await shell.completeLine("cd D")).toBe("cd DESKWEB ");
  });

  it("prints multiple path matches and keeps the line", async () => {
    const { shell, io } = makeHarness();
    const line = await shell.completeLine("cd ");
    expect(line).toBe("cd ");
    expect(io.output).toContain("DESKWEB  AUTOEXEC.BAT");
  });
});

describe("CommandHistory", () => {
  it("persists entries in localStorage and collapses consecutive duplicates", () => {
    const history = new CommandHistory();
    history.add("ver");
    history.add("ver");
    history.add("dir");
    expect(history.entries()).toEqual(["ver", "dir"]);
    expect(localStorage.getItem("deskweb.shell.history")).toBe(
      JSON.stringify(["ver", "dir"]),
    );

    const restored = new CommandHistory();
    expect(restored.entries()).toEqual(["ver", "dir"]);
  });

  it("keeps only the last 100 entries", () => {
    const history = new CommandHistory();
    for (let index = 0; index < 105; index += 1) {
      history.add(`command-${index}`);
    }
    expect(history.entries()).toHaveLength(100);
    expect(history.entries()[0]).toBe("command-5");
    expect(history.entries()[99]).toBe("command-104");
  });
});
