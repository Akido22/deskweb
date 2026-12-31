import { beforeEach, describe, expect, it } from "vitest";
import { AppRegistryImpl } from "../src/kernel/apps";
import {
  commandRegistry,
  commands,
  getCommand,
  getCommandDefinition,
  getCommandNames,
} from "../src/shell/commands";
import { COMMAND_METADATA } from "../src/shell/commands/catalog";
import {
  CommandRegistry,
  type CommandDefinition,
  type CommandPermission,
} from "../src/shell/commands/registry";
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

function makeShell(
  registry: CommandRegistry = commandRegistry,
  permissionCheck?: (permission: CommandPermission) => boolean,
) {
  const io = new TestIO();
  const shell = new Shell({
    vfs: new MemoryVfs(),
    io,
    apps: new AppRegistryImpl(),
    registry,
    permissionCheck,
  });
  return { shell, io };
}

beforeEach(() => {
  localStorage.clear();
});

describe("command registry", () => {
  it("keeps legacy exports and pairs every command with metadata and aliases", () => {
    const names = getCommandNames();
    expect(names).toEqual(Object.keys(commands).sort());
    expect(names).toEqual(COMMAND_METADATA.map((entry) => entry.name).sort());
    expect(names).toContain("help");
    expect(names).toContain("which");

    for (const name of names) {
      const definition = getCommandDefinition(name);
      expect(definition?.name).toBe(name);
      expect(definition?.summary.length).toBeGreaterThan(0);
      expect(
        definition?.usage === name || definition?.usage.startsWith(`${name} `),
      ).toBe(true);
      expect(getCommand(name)).toBe(commands[name]);
      expect(commandRegistry.get(name)?.handler).toBe(commands[name]);
    }

    const sample: CommandDefinition = {
      name: "alpha",
      aliases: ["al"],
      summary: "Sample command",
      usage: "alpha",
      category: "shell",
      handler: async () => 0,
    };
    const aliased = new CommandRegistry([sample]);
    expect(aliased.get("al")).toBe(sample);
    expect(aliased.resolveName("al")).toBe("alpha");
    expect(aliased.isAlias("al")).toBe(true);
    expect(aliased.names()).toEqual(["alpha"]);
    expect(aliased.completionNames()).toEqual(["al", "alpha"]);
    expect(aliased.get("alpha")?.handler).toBe(sample.handler);
    expect(
      () =>
        new CommandRegistry([
          sample,
          { ...sample, name: "beta", usage: "beta", aliases: ["al"] },
        ]),
    ).toThrow(/Duplicate command alias/);
  });

  it("drives help, which, usage and permission checks from the registry", async () => {
    const { shell, io } = makeShell();

    await shell.executeLine("help");
    expect(io.output).toContain("shell commands:");
    expect(io.output).toContain("Files:");
    expect(io.output).toContain("copy <src> <dst>");

    io.output = "";
    await shell.executeLine("help copy");
    expect(io.output).toContain("copy <src> <dst>");
    expect(io.output).toContain("Copy a file or directory");
    expect(io.output).toContain("Category:    Files");

    io.output = "";
    await shell.executeLine("copy");
    expect(io.output).toContain("Usage: copy <src> <dst>");

    io.output = "";
    await shell.executeLine("which copy");
    expect(io.output).toContain("copy <src> <dst>");

    io.output = "";
    await shell.executeLine("help nosuch");
    expect(io.output).toContain("Unknown command: nosuch");

    // Tab completion reads the same registry: command names and `help` args.
    expect(await shell.completeLine("whi")).toBe("which ");
    expect(await shell.completeLine("help co")).toBe("help copy ");

    let runs = 0;
    const guarded: CommandDefinition = {
      name: "netprobe",
      aliases: ["np"],
      summary: "Network probe used only by this test",
      usage: "netprobe <host>",
      category: "network",
      permissions: ["network"],
      handler: async (ctx) => {
        runs += 1;
        ctx.io.writeLine("probe ran");
        return 0;
      },
    };
    const registry = new CommandRegistry([
      ...commandRegistry.definitions(),
      guarded,
    ]);

    const denied = makeShell(registry);
    await denied.shell.executeLine("netprobe example.com");
    expect(denied.io.output).toContain("Access denied: netprobe");
    expect(denied.io.output).toContain("Settings");
    expect(runs).toBe(0);

    const allowed = makeShell(registry, () => true);
    await allowed.shell.executeLine("np example.com");
    expect(allowed.io.output).toContain("probe ran");
    expect(runs).toBe(1);
  });
});
