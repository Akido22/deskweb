import { beforeEach, describe, expect, it } from "vitest";
import { AppRegistryImpl } from "../src/kernel/apps";
import { commands } from "../src/shell/commands";
import { Shell } from "../src/shell/shell";
import type { TerminalIO } from "../src/shell/terminalio";
import { MemoryVfs } from "../src/vfs";
import { parseArchive } from "../src/vfs/archive";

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

function makeShell(cwd?: string) {
  const io = new TestIO();
  const vfs = new MemoryVfs();
  const shell = new Shell({
    vfs,
    io,
    apps: new AppRegistryImpl(),
    cwd,
  });
  return { shell, io, vfs };
}

beforeEach(() => {
  localStorage.clear();
});

describe("local file utilities", () => {
  it("filters text from files and pipes and bounds its output", async () => {
    const { shell, io, vfs } = makeShell();
    expect("head" in commands && "zip" in commands).toBe(true);
    expect(
      (
        await vfs.writeFile(
          "C:\\DATA.TXT",
          "banana\nApple\ncherry\napple pie\n",
        )
      ).ok,
    ).toBe(true);

    await shell.executeLine("head DATA.TXT");
    expect(io.output).toBe("banana\nApple\ncherry\napple pie\n");

    io.output = "";
    await shell.executeLine("head -n 2 DATA.TXT");
    expect(io.output).toBe("banana\nApple\n");

    io.output = "";
    await shell.executeLine("tail -n 2 DATA.TXT");
    expect(io.output).toBe("cherry\napple pie\n");

    io.output = "";
    await shell.executeLine("type DATA.TXT | grep -in apple");
    expect(io.output).toBe("2:Apple\n4:apple pie\n");

    io.output = "";
    await shell.executeLine("type DATA.TXT | sort -r");
    expect(io.output).toBe("cherry\nbanana\napple pie\nApple\n");

    io.output = "";
    await shell.executeLine("wc DATA.TXT");
    expect(io.output).toBe("4 lines, 5 words, 30 bytes\n");

    // grep exits 1 without matches, so the && chain must not continue.
    io.output = "";
    await shell.executeLine("grep zzz DATA.TXT && echo found");
    expect(io.output).not.toContain("found");
    await shell.executeLine("grep apple DATA.TXT && echo found");
    expect(io.output).toContain("apple pie");
    expect(io.output).toContain("found");

    // VFS and argument errors stay readable.
    io.output = "";
    await shell.executeLine("head MISSING.TXT");
    expect(io.output).toContain("File not found: c:\\missing.txt");
    io.output = "";
    await shell.executeLine("head C:\\");
    expect(io.output).toContain("Is a directory: c:\\");
    io.output = "";
    await shell.executeLine("head");
    expect(io.output).toContain("Usage: head [-n lines] [file]");
    io.output = "";
    await shell.executeLine("grep -x data");
    expect(io.output).toContain("grep: unknown option: -x");

    // File comparison reports equal files and line differences.
    await vfs.writeFile("C:\\A.TXT", "one\ntwo\nthree\n");
    await vfs.writeFile("C:\\B.TXT", "one\n2\nthree\n");
    io.output = "";
    await shell.executeLine("fc A.TXT A.TXT");
    expect(io.output).toContain("FC: no differences encountered");
    io.output = "";
    await shell.executeLine("fc A.TXT B.TXT");
    expect(io.output).toContain("Comparing files C:\\A.TXT and C:\\B.TXT");
    expect(io.output).toContain(
      "***** C:\\A.TXT\ntwo\n***** C:\\B.TXT\n2\n*****",
    );
    expect(io.output).toContain("FC: 1 line(s) differ");

    // Oversized single lines and oversized files are refused with limits.
    const manyLines = Array.from(
      { length: 1005 },
      (_, index) => `line ${String(index).padStart(4, "0")}`,
    ).join("\n");
    await vfs.writeFile("C:\\LINES.TXT", manyLines);
    io.output = "";
    await shell.executeLine("sort LINES.TXT");
    const printed = io.output.trimEnd().split("\n");
    expect(printed).toHaveLength(1001);
    expect(printed[1000]).toContain("output truncated");

    await vfs.writeFile("C:\\BIG.TXT", "x".repeat(1024 * 1024 + 1));
    io.output = "";
    await shell.executeLine("wc BIG.TXT");
    expect(io.output).toContain("File is too large for this command");
  });

  it("packs and extracts ZIP archives through the shared archive code", async () => {
    const { shell, io, vfs } = makeShell("C:\\SRC");
    expect((await vfs.mkdir("C:\\SRC")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\SRC\\SUB")).ok).toBe(true);
    expect((await vfs.mkdir("C:\\OUT")).ok).toBe(true);
    await vfs.writeFile("C:\\SRC\\A.TXT", "alpha");
    await vfs.writeFile("C:\\SRC\\SUB\\B.TXT", "beta");

    await shell.executeLine("zip pack A.TXT SUB");
    expect(io.output).toContain("  adding: A.TXT");
    expect(io.output).toContain("  adding: SUB/B.TXT");
    expect(io.output).toContain(
      "Archive created: C:\\SRC\\PACK.ZIP (2 file(s)",
    );

    const archive = await vfs.readBinary("C:\\SRC\\PACK.ZIP");
    expect(archive.ok).toBe(true);
    if (archive.ok) {
      const parsed = await parseArchive(
        new Uint8Array(archive.value),
        "PACK.ZIP",
      );
      expect(Array.from(parsed.files.keys()).sort()).toEqual([
        "A.TXT",
        "SUB/B.TXT",
      ]);
      expect(new TextDecoder().decode(parsed.files.get("SUB/B.TXT"))).toBe(
        "beta",
      );
    }

    io.output = "";
    await shell.executeLine("unzip PACK.ZIP C:\\OUT");
    expect(io.output).toContain("Extracted 2 file(s) to C:\\OUT");
    expect((await vfs.readFile("C:\\OUT\\A.TXT")).ok).toBe(true);
    expect((await vfs.readFile("C:\\OUT\\SUB\\B.TXT")).ok).toBe(true);
    const extracted = await vfs.readFile("C:\\OUT\\A.TXT");
    expect(extracted.ok && extracted.value).toBe("alpha");

    // Extraction never overwrites existing files.
    io.output = "";
    await shell.executeLine("unzip PACK.ZIP C:\\OUT");
    expect(io.output).toContain("File already exists");

    // The .zip suffix is optional, and bad sources leave no archive behind.
    await shell.executeLine("zip noext A.TXT");
    expect(await vfs.exists("C:\\SRC\\NOEXT.ZIP")).toEqual({
      ok: true,
      value: true,
    });
    io.output = "";
    await shell.executeLine("zip bad MISSING.TXT");
    expect(io.output).toContain("File not found: c:\\src\\missing.txt");
    expect(await vfs.exists("C:\\SRC\\BAD.ZIP")).toEqual({
      ok: true,
      value: false,
    });
    io.output = "";
    await shell.executeLine("zip dup A.TXT A.TXT");
    expect(io.output).toContain("zip: duplicate archive entry: A.TXT");
    io.output = "";
    await shell.executeLine("unzip MISSING.ZIP");
    expect(io.output).toContain("File not found: c:\\src\\missing.zip");
  });
});
