import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppRegistryImpl, type AppDefinition } from "../src/kernel/apps";
import { APP_OPEN_EVENT, POWER_OFF_EVENT, kernelBus } from "../src/kernel/bus";
import { CommandHistory } from "../src/shell/history";
import { Shell, type ShellMode } from "../src/shell/shell";
import {
  DomTerminalIO,
  type KeyEvent,
  type TerminalIO,
} from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";
import { loadRecycleItems, restoreFromRecycle } from "../src/vfs/recycle";

class TestIO implements TerminalIO {
  output = "";
  input = "";
  promptRefreshes = 0;
  copyCount = 0;
  pasteCount = 0;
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

  copySelection(): void {
    this.copyCount += 1;
  }

  pasteClipboard(): void {
    this.pasteCount += 1;
  }

  emitKey(
    key: string,
    modifiers: Partial<
      Pick<KeyEvent, "ctrlKey" | "shiftKey" | "altKey" | "metaKey">
    > = {},
  ): void {
    const event: KeyEvent = {
      key,
      ...modifiers,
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
    expect(io.output).toContain("DeskWeb 0.13.0 «Beige»");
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

  it("del moves a file to the Recycle Bin where it can be restored", async () => {
    const { shell, vfs } = makeHarness();
    await shell.executeLine("echo hi > a.txt");
    await shell.executeLine("del a.txt");
    expect((await vfs.stat("C:\\a.txt")).ok).toBe(false);

    const items = await loadRecycleItems(vfs);
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item?.originalPath.toLowerCase()).toBe("c:\\a.txt");
    if (item === undefined) {
      return;
    }
    const restored = await restoreFromRecycle(vfs, item.id);
    expect(restored.ok).toBe(true);
    expect(await vfs.readFile("C:\\a.txt")).toEqual({ ok: true, value: "hi" });
  });

  it("copy and move operate on files", async () => {
    const { shell, vfs } = makeHarness();
    await shell.executeLine("echo data > a.txt");
    await shell.executeLine("copy a.txt b.txt");
    await shell.executeLine("move b.txt c.txt");
    expect(await vfs.readFile("C:\\a.txt")).toEqual({
      ok: true,
      value: "data",
    });
    expect(await vfs.readFile("C:\\b.txt")).toEqual({
      ok: false,
      error: expect.objectContaining({ code: "E_NOT_FOUND" }),
    });
    expect(await vfs.readFile("C:\\c.txt")).toEqual({
      ok: true,
      value: "data",
    });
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

  it("run opens any registered application, including external ones", async () => {
    const apps = new AppRegistryImpl();
    apps.register({ ...notepadDefinition, id: "hello", title: "Hello" });
    const { shell } = makeHarness({ apps, mode: "windowed" });
    const received: unknown[] = [];
    const off = kernelBus.on(APP_OPEN_EVENT, (payload) => {
      received.push(payload);
    });
    try {
      await shell.executeLine("run hello");
      expect(received).toEqual([{ appId: "hello", args: [] }]);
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
    expect(io.output).toContain("DeskWeb 0.13.0 «Beige»");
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

describe("Shell expansion commands", () => {
  it("ren renames a file", async () => {
    const { shell, vfs } = makeHarness();
    await shell.executeLine("echo data > old.txt");
    await shell.executeLine("ren old.txt new.txt");
    expect(await vfs.readFile("C:\\new.txt")).toEqual({
      ok: true,
      value: "data",
    });
    expect((await vfs.stat("C:\\old.txt")).ok).toBe(false);
  });

  it("ren reports usage when arguments are missing", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("ren old.txt");
    expect(io.output).toContain("Usage: ren <src> <dst>");
  });

  it("tree lists nested directories and files", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("tree C:\\DESKWEB");
    expect(io.output).toContain("Directory tree for C:\\DESKWEB");
    expect(io.output).toContain("DOCS\\");
    expect(io.output).toContain("README.TXT");
    expect(io.output).toContain("SYSTEM\\");
  });

  it("tree reports a missing directory", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("tree missing");
    expect(io.output).toContain("File not found");
  });

  it("tree stops at its depth limit", async () => {
    const { shell, io } = makeHarness();
    for (let index = 0; index < 9; index += 1) {
      await shell.executeLine(`mkdir level${index}`);
      await shell.executeLine(`cd level${index}`);
    }
    io.clear();
    await shell.executeLine("tree C:\\");
    expect(io.output).toContain("tree depth limited");
  });

  it("more shows long files with page markers", async () => {
    const { shell, io, vfs } = makeHarness();
    const lines = Array.from({ length: 45 }, (_, index) => `line ${index + 1}`);
    await vfs.writeFile("C:\\long.txt", lines.join("\n"));
    await shell.executeLine("more long.txt");
    expect(io.output).toContain("line 1");
    expect(io.output).toContain("line 45");
    expect(io.output).toContain("-- More --");
  });

  it("more reports usage without a file or pipe", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("more");
    expect(io.output).toContain("Usage: more <file>");
  });

  it("find searches names recursively and case-insensitively", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("mkdir SUB");
    await shell.executeLine("echo found > SUB\\note.txt");
    io.clear();
    await shell.executeLine("find NOTE");
    expect(io.output).toContain("C:\\SUB\\NOTE.TXT");
  });

  it("find searches a given starting path", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("mkdir SUB");
    await shell.executeLine("echo found > SUB\\note.txt");
    io.clear();
    await shell.executeLine("find note SUB");
    expect(io.output).toContain("C:\\SUB\\NOTE.TXT");
  });

  it("find prints nothing when no name matches", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("mkdir SUB");
    await shell.executeLine("echo found > SUB\\note.txt");
    io.clear();
    await shell.executeLine("find absent-name");
    expect(io.output).not.toContain("NOTE.TXT");
  });

  it("date and time print the local clock", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date(2026, 11, 22, 15, 36, 4));
      const { shell, io } = makeHarness();
      await shell.executeLine("date");
      await shell.executeLine("time");
      expect(io.output).toContain("Current date is Tue 12-22-2026");
      expect(io.output).toContain("Current time is 15:36:04");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Environment variables", () => {
  it("set stores values and %VAR% expands arguments", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("set NAME=world");
    await shell.executeLine("echo hello %NAME%");
    expect(io.output).toContain("hello world");
  });

  it("set keeps spaces and lists variables including CD and PATH", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("set GREETING=hello world");
    await shell.executeLine("echo %GREETING%");
    expect(io.output).toContain("hello world");
    io.clear();
    await shell.executeLine("set");
    expect(io.output).toContain("GREETING=hello world");
    expect(io.output).toContain("PATH=C:\\DESKWEB");
    expect(io.output).toContain("CD=C:\\");
  });

  it("set NAME= clears a variable and unknown names stay literal", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("set NAME=world");
    await shell.executeLine("set NAME=");
    await shell.executeLine("echo [%NAME%] [%UNKNOWN%] 100%");
    expect(io.output).toContain("[%NAME%] [%UNKNOWN%] 100%");
  });

  it("updates %CD% after cd", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("cd DESKWEB");
    await shell.executeLine("echo %CD%");
    expect(io.output).toContain("C:\\DESKWEB");
  });

  it("reports invalid variable names", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("set 1BAD=value");
    expect(io.output).toContain("Invalid variable name: 1BAD");
  });
});

describe("Command aliases", () => {
  it("defines and expands an alias in command position", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("alias hi=echo hello");
    await shell.executeLine("hi");
    expect(io.output).toContain("hello");
  });

  it("passes user arguments to the alias target", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("echo data > a.txt");
    await shell.executeLine("alias show=type");
    await shell.executeLine("show a.txt");
    expect(io.output).toContain("data");
  });

  it("lists and removes aliases", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("alias hi=echo hello");
    await shell.executeLine("alias");
    expect(io.output).toContain("hi=echo hello");
    await shell.executeLine("unalias hi");
    io.clear();
    await shell.executeLine("hi");
    expect(io.output).toContain("Bad command or file name: hi");
  });

  it("stops recursive aliases", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("alias a=b");
    await shell.executeLine("alias b=a");
    await shell.executeLine("a");
    expect(io.output).toContain("Alias recursion detected");
  });

  it("reports unknown aliases on use and removal", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("alias missing");
    await shell.executeLine("unalias missing");
    expect(io.output).toContain("Alias not defined: missing");
  });
});

describe("Persisted shell state", () => {
  it("restores variables, a PATH override and aliases in a new Shell", async () => {
    const first = makeHarness();
    await first.shell.executeLine("set GREETING=hello world");
    await first.shell.executeLine("set PATH=C:\\BIN");
    await first.shell.executeLine("alias hi=echo hello");

    const second = makeHarness();
    await second.shell.executeLine("echo %GREETING%");
    await second.shell.executeLine("echo %PATH%");
    await second.shell.executeLine("hi");
    expect(second.io.output).toContain("hello world");
    expect(second.io.output).toContain("C:\\BIN");
    expect(second.io.output).toContain("hello");
  });

  it("persists deleted variables and removed aliases", async () => {
    const first = makeHarness();
    await first.shell.executeLine("set NAME=world");
    await first.shell.executeLine("alias hi=echo hello");
    await first.shell.executeLine("set NAME=");
    await first.shell.executeLine("unalias hi");

    const second = makeHarness();
    await second.shell.executeLine("echo [%NAME%]");
    await second.shell.executeLine("hi");
    expect(second.io.output).toContain("[%NAME%]");
    expect(second.io.output).toContain("Bad command or file name: hi");
  });

  it("ignores invalid entries and keeps CD tied to the current directory", async () => {
    localStorage.setItem(
      "deskweb.shell.state",
      JSON.stringify({
        version: 1,
        variables: {
          CD: "C:\\WRONG",
          "1BAD": "x",
          OK: "fine",
          BIG: "x".repeat(600),
        },
        aliases: {
          alias: "echo nope",
          bad: "echo hello && echo world",
          good: "echo yes",
        },
      }),
    );

    const { shell, io } = makeHarness();
    await shell.executeLine("echo %CD% [%OK%] [%1BAD%]");
    expect(io.output).toContain("C:\\ [fine] [%1BAD%]");
    io.clear();
    await shell.executeLine("bad");
    expect(io.output).toContain("Bad command or file name: bad");
    await shell.executeLine("good");
    expect(io.output).toContain("yes");
  });
});

describe("Shell operators", () => {
  it("&& runs the next command only after success", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("echo first && echo second");
    expect(io.output).toContain("first");
    expect(io.output).toContain("second");
  });

  it("&& skips the next command after a failure", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("type missing.txt && echo SHOULD_NOT_RUN");
    expect(io.output).toContain("File not found");
    expect(io.output).not.toContain("SHOULD_NOT_RUN");
  });

  it("&& skips chained commands but a semicolon still runs", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine(
      "type missing.txt && echo SHOULD_A && echo SHOULD_B; echo SEMICOLON_RAN",
    );
    expect(io.output).not.toContain("SHOULD_A");
    expect(io.output).not.toContain("SHOULD_B");
    expect(io.output).toContain("SEMICOLON_RAN");
  });

  it("pipes type output to more", async () => {
    const { shell, io, vfs } = makeHarness();
    const lines = Array.from(
      { length: 30 },
      (_, index) => `piped ${index + 1}`,
    );
    await vfs.writeFile("C:\\piped.txt", lines.join("\n"));
    await shell.executeLine("type piped.txt | more");
    expect(io.output).toContain("piped 1");
    expect(io.output).toContain("piped 30");
    expect(io.output).toContain("-- More --");
  });

  it("pipes dir and find output to more", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("dir | more");
    await shell.executeLine("find readme | more");
    expect(io.output).toContain("Directory of C:\\");
    expect(io.output).toContain("README.TXT");
  });

  it("keeps redirects on the last pipeline stage", async () => {
    const { shell, vfs } = makeHarness();
    await vfs.writeFile("C:\\a.txt", "hello");
    await shell.executeLine("type a.txt | more > out.txt");
    expect(await vfs.readFile("C:\\out.txt")).toEqual({
      ok: true,
      value: "hello\n",
    });
  });

  it("uses the last stage exit code for a following &&", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("echo ok > a.txt");
    await shell.executeLine("type a.txt | more && echo PIPE_OK");
    await shell.executeLine("type a.txt | type missing.txt && echo PIPE_FAIL");
    expect(io.output).toContain("PIPE_OK");
    expect(io.output).toContain("File not found");
    expect(io.output).not.toContain("PIPE_FAIL");
  });

  it("keeps pipes and && inside quotes as text", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine('echo "a | b && c"');
    expect(io.output).toContain("a | b && c");
  });
});

describe("history command", () => {
  it("lists history and filters entries by pattern", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("ver");
    await shell.executeLine("echo needle");
    io.clear();
    await shell.executeLine("history needle");
    expect(io.output).toContain("echo needle");
    expect(io.output).not.toContain("ver");
  });

  it("lists every entry without a pattern", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("ver");
    await shell.executeLine("dir");
    io.clear();
    await shell.executeLine("history");
    expect(io.output).toContain("ver");
    expect(io.output).toContain("dir");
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
    expect(io.output).toContain("cd  clip  cls  copy");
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

  it("completes the shared prefix of several path matches", async () => {
    const { shell, io } = makeHarness();
    await shell.executeLine("echo one > beta1.txt");
    await shell.executeLine("echo two > beta2.txt");
    io.clear();
    const line = await shell.completeLine("type be");
    expect(line).toBe("type beta");
    expect(io.output).toContain("beta1.txt  beta2.txt");
  });

  it("offers aliases as command completions", async () => {
    const { shell } = makeHarness();
    await shell.executeLine("alias zed=ver");
    expect(await shell.completeLine("ze")).toBe("zed ");
  });

  it("Ctrl+Shift+C and Ctrl+Shift+V call the clipboard hooks", async () => {
    const { shell, io } = makeHarness();
    shell.start({ mode: "fullscreen" });
    io.emitKey("c", { ctrlKey: true, shiftKey: true });
    io.emitKey("v", { ctrlKey: true, shiftKey: true });
    io.emitKey("c");
    expect(io.copyCount).toBe(1);
    expect(io.pasteCount).toBe(1);
  });
});

describe("DOM terminal clipboard", () => {
  function setClipboard(value: unknown): () => void {
    const own = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      value,
      configurable: true,
    });
    return () => {
      if (own !== undefined) {
        Object.defineProperty(navigator, "clipboard", own);
      } else {
        Reflect.deleteProperty(navigator, "clipboard");
      }
    };
  }

  function setExecCommand(value: unknown): () => void {
    const own = Object.getOwnPropertyDescriptor(document, "execCommand");
    Object.defineProperty(document, "execCommand", {
      value,
      configurable: true,
    });
    return () => {
      if (own !== undefined) {
        Object.defineProperty(document, "execCommand", own);
      } else {
        Reflect.deleteProperty(document, "execCommand");
      }
    };
  }

  it("copies selected input and pastes through the Clipboard API", async () => {
    const container = document.createElement("div");
    document.body.append(container);
    const io = new DomTerminalIO(container);
    const clipboard = {
      readText: vi.fn().mockResolvedValue("ver"),
      writeText: vi.fn().mockResolvedValue(undefined),
    };
    const restoreClipboard = setClipboard(clipboard);
    try {
      const input =
        container.querySelector<HTMLInputElement>(".terminal-input");
      expect(input).not.toBeNull();
      io.setInputLine("dir");
      input?.setSelectionRange(0, 3);
      io.copySelection();
      expect(clipboard.writeText).toHaveBeenCalledWith("dir");
      await io.pasteClipboard();
      expect(input?.value).toBe("ver");
    } finally {
      restoreClipboard();
      io.dispose();
      container.remove();
    }
  });

  it("falls back to execCommand when the Clipboard API is missing", () => {
    const container = document.createElement("div");
    document.body.append(container);
    const io = new DomTerminalIO(container);
    const execCommand = vi.fn().mockReturnValue(true);
    const restoreClipboard = setClipboard(undefined);
    const restoreExecCommand = setExecCommand(execCommand);
    try {
      io.setInputLine("dir");
      io.copySelection();
      expect(execCommand).toHaveBeenCalledWith("copy");
    } finally {
      restoreExecCommand();
      restoreClipboard();
      io.dispose();
      container.remove();
    }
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
