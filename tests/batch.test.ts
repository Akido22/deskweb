import { beforeEach, describe, expect, it } from "vitest";
import { AppRegistryImpl, type SystemApi } from "../src/kernel/apps";
import { MAX_BATCH_DEPTH, MAX_BATCH_STEPS } from "../src/shell/batch";
import { commands } from "../src/shell/commands";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";

class TestIO implements TerminalIO {
  output = "";

  write(text: string): void {
    // Mirror DomTerminalIO: write() terminates a line when it has no newline.
    this.output += text.endsWith("\n") ? text : `${text}\n`;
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

function makeShell(cwd?: string, system?: SystemApi) {
  const io = new TestIO();
  const vfs = new MemoryVfs();
  const shell = new Shell({
    vfs,
    io,
    apps: new AppRegistryImpl(),
    cwd,
    system,
  });
  return { shell, io, vfs };
}

const emptySystem: SystemApi = {
  listWindows: () => [],
  closeWindow: () => undefined,
};

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

beforeEach(() => {
  localStorage.clear();
});

describe("batch scripts and background tasks", () => {
  it("runs rem, set, if, for, call, goto and exit /b through shared shell lines", async () => {
    const { shell, io, vfs } = makeShell("C:\\JOBS");
    expect((await vfs.mkdir("C:\\JOBS")).ok).toBe(true);
    expect("call" in commands && "sleep" in commands).toBe(true);
    const demo = [
      "@echo off",
      "rem batch demo",
      "set NAME=world",
      'if "%NAME%"=="world" echo hello %NAME%',
      "if not exist C:\\NOPE.TXT echo missing-ok",
      "if exist C:\\JOBS\\DEMO.BAT echo exists-ok",
      'for %%i in (one,two,"three four") do echo item=%%i',
      "echo saved > OUT.TXT",
      "call :sub 0",
      "call INNER.BAT",
      "if errorlevel 1 echo inner-failed code=%ERRORLEVEL%",
      "goto after",
      ":sub",
      "echo sub=%1",
      "exit /b 1",
      ":after",
      "echo tail-ok",
    ].join("\r\n");
    await vfs.writeFile("C:\\JOBS\\DEMO.BAT", demo);
    await vfs.writeFile("C:\\JOBS\\INNER.BAT", "echo inner\nexit /b 1\n");

    await shell.executeLine("call DEMO.BAT");
    expect(io.output).toBe(
      [
        "hello world",
        "missing-ok",
        "exists-ok",
        "item=one",
        "item=two",
        "item=three four",
        "sub=0",
        "inner",
        "inner-failed code=1",
        "tail-ok",
        "",
      ].join("\n"),
    );
    const redirected = await vfs.readFile("C:\\JOBS\\OUT.TXT");
    expect(redirected.ok && redirected.value).toBe("saved");

    // `batch` is an alias; a missing extension resolves to .bat.
    io.output = "";
    await shell.executeLine("batch inner");
    expect(io.output).toBe("inner\n");
    io.output = "";
    await shell.executeLine("call NOPE.BAT");
    expect(io.output).toContain("Batch file not found: NOPE.BAT");
  });

  it("bounds loops and recursion and lists/stops background tasks", async () => {
    const { shell, io, vfs } = makeShell("C:\\JOBS", emptySystem);
    expect((await vfs.mkdir("C:\\JOBS")).ok).toBe(true);
    await vfs.writeFile("C:\\JOBS\\LOOP.BAT", ":again\ngoto again\n");
    await vfs.writeFile("C:\\JOBS\\REC.BAT", "call REC.BAT\n");

    await shell.executeLine("call LOOP.BAT");
    expect(io.output).toContain(
      `Batch: execution limit exceeded (${MAX_BATCH_STEPS} steps)`,
    );
    io.output = "";
    await shell.executeLine("call REC.BAT");
    expect(io.output).toContain(
      `Batch: call depth limit exceeded (${MAX_BATCH_DEPTH})`,
    );

    // A running task stays visible in tasklist until taskkill aborts it.
    io.output = "";
    await shell.executeLine("start /b sleep 30");
    expect(io.output).toContain("Started background task task-1: sleep 30");
    io.output = "";
    await shell.executeLine("tasklist");
    expect(io.output).toContain("Background tasks (1):");
    expect(io.output).toMatch(/task-1\s+running\s+sleep 30/);
    io.output = "";
    await shell.executeLine("taskkill task-1");
    expect(io.output).toContain("Stopped background task task-1: sleep 30");
    io.output = "";
    await shell.executeLine("tasklist");
    expect(io.output).not.toContain("task-1");
    expect(io.output).not.toContain("Background tasks");

    // Quick background commands finish and remain listed as completed.
    io.output = "";
    await shell.executeLine("start /b echo bg-done");
    await pause(10);
    expect(io.output).toContain("bg-done");
    io.output = "";
    await shell.executeLine("tasklist");
    expect(io.output).toMatch(/task-2\s+completed\s+echo bg-done/);
    io.output = "";
    await shell.executeLine("taskkill task-2");
    expect(io.output).toContain("Stopped background task task-2: echo bg-done");
  });
});
