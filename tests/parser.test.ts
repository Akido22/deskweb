import { describe, expect, it } from "vitest";
import { MAX_LINE_LENGTH, parseLine } from "../src/shell/parser";

describe("shell parser", () => {
  it("parses dir with no arguments", () => {
    const result = parseLine("dir");
    expect(result.errors).toEqual([]);
    expect(result.commands).toHaveLength(1);
    expect(result.commands[0]).toMatchObject({
      name: "dir",
      args: [],
      raw: "dir",
    });
  });

  it("parses multiple bare words", () => {
    const result = parseLine("echo hello world");
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ["hello", "world"],
    });
  });

  it("parses quoted words and keeps their content", () => {
    const result = parseLine('type "my file.txt"');
    expect(result.commands[0]).toMatchObject({
      name: "type",
      args: ["my file.txt"],
    });
  });

  it("parses a redirect target", () => {
    const result = parseLine("echo hi > out.txt");
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ["hi"],
      redirect: "out.txt",
    });
  });

  it("does not treat > inside quotes as a redirect", () => {
    const result = parseLine('echo "a > b"');
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ["a > b"],
    });
    expect(result.commands[0]?.redirect).toBeUndefined();
  });

  it("supports escaped quotes inside quoted words", () => {
    const result = parseLine('echo "a \\"b\\" c"');
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ['a "b" c'],
    });
  });

  it("supports semicolons inside quotes", () => {
    const result = parseLine('echo "a; b"; ver');
    expect(result.commands).toHaveLength(2);
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ["a; b"],
    });
    expect(result.commands[1]).toMatchObject({ name: "ver", args: [] });
  });

  it("parses several commands separated by semicolons", () => {
    const result = parseLine("dir; cls");
    expect(result.commands.map((command) => command.name)).toEqual([
      "dir",
      "cls",
    ]);
  });

  it("ignores a trailing empty part after a semicolon", () => {
    const result = parseLine("dir;");
    expect(result.errors).toEqual([]);
    expect(result.commands).toHaveLength(1);
    expect(result.commands[0]?.name).toBe("dir");
  });

  it("ignores empty input and whitespace-only input", () => {
    expect(parseLine("")).toEqual({ commands: [], errors: [] });
    expect(parseLine("   \t  ")).toEqual({ commands: [], errors: [] });
    expect(parseLine(";;;")).toEqual({ commands: [], errors: [] });
  });

  it("reports an unclosed quote and returns no commands", () => {
    const result = parseLine('echo "unclosed');
    expect(result.commands).toEqual([]);
    expect(result.errors[0]?.code).toBe("E_UNCLOSED_QUOTE");
  });

  it("reports a missing redirect target", () => {
    const result = parseLine("echo hi >");
    expect(result.commands).toEqual([]);
    expect(result.errors[0]?.code).toBe("E_EMPTY_REDIRECT");
  });

  it("reports lines longer than the limit", () => {
    const result = parseLine("a".repeat(MAX_LINE_LENGTH + 1));
    expect(result.commands).toEqual([]);
    expect(result.errors[0]?.code).toBe("E_LINE_TOO_LONG");
  });

  it("accepts a line of exactly the maximum length", () => {
    const result = parseLine("a".repeat(MAX_LINE_LENGTH));
    expect(result.errors).toEqual([]);
    expect(result.commands).toHaveLength(1);
  });

  it("lowercases only the command name", () => {
    expect(parseLine("DIR").commands[0]?.name).toBe("dir");
    expect(parseLine("Dir").commands[0]?.name).toBe("dir");
    const mixed = parseLine("TYPE MixedCase.TXT");
    expect(mixed.commands[0]).toMatchObject({
      name: "type",
      args: ["MixedCase.TXT"],
    });
  });

  it("supports quoted redirect paths", () => {
    const result = parseLine('echo hi > "my file.txt"');
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ["hi"],
      redirect: "my file.txt",
    });
  });

  it("parses && between commands", () => {
    const result = parseLine("echo first && echo second");
    expect(result.errors).toEqual([]);
    expect(result.commands).toHaveLength(2);
    expect(result.commands[1]).toMatchObject({
      name: "echo",
      args: ["second"],
      operator: "&&",
    });
    expect(result.commands[0]?.operator).toBeUndefined();
  });

  it("parses pipes between commands", () => {
    const result = parseLine("dir | more");
    expect(result.errors).toEqual([]);
    expect(result.commands.map((command) => command.name)).toEqual([
      "dir",
      "more",
    ]);
    expect(result.commands[1]?.operator).toBe("|");
  });

  it("parses mixed semicolons, && and pipes", () => {
    const result = parseLine("dir; ver && type a.txt | more");
    expect(result.commands.map((command) => command.operator)).toEqual([
      undefined,
      ";",
      "&&",
      "|",
    ]);
  });

  it("does not treat && or | inside quotes as operators", () => {
    const result = parseLine('echo "a | b && c"');
    expect(result.commands).toHaveLength(1);
    expect(result.commands[0]).toMatchObject({
      name: "echo",
      args: ["a | b && c"],
    });
  });

  it("allows redirects combined with pipes", () => {
    const result = parseLine("type a.txt | more > out.txt");
    expect(result.commands).toHaveLength(2);
    expect(result.commands[1]).toMatchObject({
      name: "more",
      operator: "|",
      redirect: "out.txt",
    });
  });

  it("reports missing commands after && or |", () => {
    expect(parseLine("echo hi &&").errors[0]?.code).toBe("E_EMPTY_COMMAND");
    expect(parseLine("dir |").errors[0]?.code).toBe("E_EMPTY_COMMAND");
    expect(parseLine("&& ver").errors[0]?.code).toBe("E_EMPTY_COMMAND");
    expect(parseLine("dir || ver").errors[0]?.code).toBe("E_EMPTY_COMMAND");
  });

  it("still ignores empty semicolon parts around operators", () => {
    const result = parseLine("dir;; echo hi ;");
    expect(result.errors).toEqual([]);
    expect(result.commands.map((command) => command.name)).toEqual([
      "dir",
      "echo",
    ]);
  });
});
