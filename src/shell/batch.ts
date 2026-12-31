/**
 * Batch (.bat/.cmd) interpreter. It implements the small DOS-style language
 * used by DeskWeb scripts (rem, set, %VAR%, if, for, goto, call, exit /b) and
 * runs everything else through the shell's own line executor, so pipes,
 * redirection, aliases and built-in commands behave exactly as at the prompt.
 */
import { writeVfsError } from "./format";
import type { CommandExit, ShellContext } from "./shell";
import { splitLines } from "./commands/text-io";

/** Executed statements allowed in one top-level batch invocation. */
export const MAX_BATCH_STEPS = 1000;
/** Nesting limit for `call` (files and `:label` subroutines). */
export const MAX_BATCH_DEPTH = 8;

interface BatchBudget {
  steps: number;
  depth: number;
  echo: boolean;
  stopped: boolean;
  exitCode: CommandExit;
}

interface BatchFrame {
  lines: string[];
  labels: Map<string, number>;
  label: string;
  args: string[];
  pc: number;
  lastExit: CommandExit;
}

type Flow =
  | { kind: "next" }
  | { kind: "return"; code: CommandExit }
  | { kind: "exit"; code: CommandExit };

interface Word {
  value: string;
  start: number;
  end: number;
}

/** Quote-aware words with offsets, so the command tail can be sliced verbatim. */
function splitWords(text: string): Word[] {
  const words: Word[] = [];
  let index = 0;
  while (index < text.length) {
    while (index < text.length && isSpace(text[index] ?? "")) {
      index += 1;
    }
    if (index >= text.length) {
      break;
    }
    const start = index;
    let value = "";
    while (index < text.length && !isSpace(text[index] ?? "")) {
      const char = text[index] ?? "";
      if (char === '"') {
        index += 1;
        while (index < text.length && text[index] !== '"') {
          if (text[index] === "\\" && text[index + 1] === '"') {
            value += '"';
            index += 2;
            continue;
          }
          value += text[index] ?? "";
          index += 1;
        }
        if (text[index] === '"') {
          index += 1;
        }
        continue;
      }
      value += char;
      index += 1;
    }
    words.push({ value, start, end: index });
  }
  return words;
}

function isSpace(char: string): boolean {
  return char === " " || char === "\t";
}

/** Split a `for` item list on spaces, tabs and commas outside quotes. */
function splitItems(text: string): string[] {
  const items: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (char === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && (isSpace(char) || char === ",")) {
      if (current.length > 0) {
        items.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (current.length > 0) {
    items.push(current);
  }
  return items;
}

function buildLabels(lines: readonly string[]): Map<string, number> {
  const labels = new Map<string, number>();
  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed.startsWith(":") && !trimmed.startsWith("::")) {
      const name = trimmed.slice(1).trim().toLowerCase();
      if (name.length > 0 && !labels.has(name)) {
        labels.set(name, index);
      }
    }
  });
  return labels;
}

function exitCodeFromNumber(value: number): CommandExit {
  return value === 0 ? 0 : 1;
}

/**
 * Runs batch files for one shell. The step budget and call depth are shared by
 * every nested file and `call :label`, which bounds infinite `goto` loops and
 * recursive scripts.
 */
export class BatchRunner {
  private readonly budget: BatchBudget;

  constructor(
    private readonly ctx: ShellContext,
    budget?: BatchBudget,
  ) {
    this.budget = budget ?? {
      steps: 0,
      depth: 0,
      echo: false,
      stopped: false,
      exitCode: 0,
    };
  }

  /** Run a batch file; returns the script's exit code. */
  async runFile(file: string, args: string[] = []): Promise<CommandExit> {
    return this.runFileFrame(file, args);
  }

  private async runFileFrame(
    file: string,
    args: string[],
  ): Promise<CommandExit> {
    if (this.budget.depth >= MAX_BATCH_DEPTH) {
      this.fail(
        `Batch: call depth limit exceeded (${MAX_BATCH_DEPTH}): ${file}`,
      );
      return 1;
    }
    const resolved = await this.resolveFile(file);
    if (resolved === null) {
      return 1;
    }
    const read = await this.ctx.vfs.readFile(resolved);
    if (!read.ok) {
      writeVfsError(this.ctx, read.error);
      return 1;
    }
    const lines = splitLines(read.value.replace(/^\uFEFF/, ""));
    const frame: BatchFrame = {
      lines,
      labels: buildLabels(lines),
      label: resolved.toUpperCase(),
      args,
      pc: 0,
      lastExit: 0,
    };
    this.budget.depth += 1;
    try {
      return await this.runFrame(frame);
    } finally {
      this.budget.depth -= 1;
    }
  }

  /** Resolve `<name>`, `<name>.bat` and `<name>.cmd` relative to the shell cwd. */
  private async resolveFile(raw: string): Promise<string | null> {
    const attempts = [raw];
    const base = raw.slice(
      Math.max(raw.lastIndexOf("\\"), raw.lastIndexOf("/")) + 1,
    );
    if (!base.includes(".")) {
      attempts.push(`${raw}.bat`, `${raw}.cmd`);
    }
    for (const attempt of attempts) {
      const normalized = this.ctx.vfs.normalize(attempt, this.ctx.cwd);
      if (!normalized.ok) {
        continue;
      }
      const stat = await this.ctx.vfs.stat(normalized.value);
      if (stat.ok && stat.value.type === "file") {
        return normalized.value;
      }
    }
    const normalized = this.ctx.vfs.normalize(raw, this.ctx.cwd);
    if (!normalized.ok) {
      writeVfsError(this.ctx, normalized.error);
    } else {
      this.ctx.io.writeLine(`Batch file not found: ${raw}`);
    }
    return null;
  }

  private async runFrame(frame: BatchFrame): Promise<CommandExit> {
    while (frame.pc < frame.lines.length) {
      if (this.budget.stopped) {
        return this.budget.exitCode;
      }
      if (this.ctx.signal?.aborted) {
        return 1;
      }
      const rawLine = frame.lines[frame.pc] ?? "";
      frame.pc += 1;
      this.budget.steps += 1;
      if (this.budget.steps > MAX_BATCH_STEPS) {
        this.fail(
          `Batch: execution limit exceeded (${MAX_BATCH_STEPS} steps): ${frame.label}`,
        );
        return 1;
      }
      const flow = await this.executeLine(rawLine, frame);
      if (flow.kind !== "next") {
        return flow.code;
      }
    }
    return this.budget.stopped ? this.budget.exitCode : frame.lastExit;
  }

  private fail(message: string): void {
    this.ctx.io.writeLine(message);
    this.budget.stopped = true;
    this.budget.exitCode = 1;
  }

  private syntaxError(frame: BatchFrame, message: string): Flow {
    this.ctx.io.writeLine(message);
    frame.lastExit = 1;
    return { kind: "next" };
  }

  /**
   * Expand a batch line: positional arguments %1..%9, the dynamic %ERRORLEVEL%,
   * then %VAR% through the shell environment. Undefined variables expand to
   * empty, as in DOS.
   */
  private expand(line: string, frame: BatchFrame): string {
    const positional = line
      .replace(/%([1-9])/g, (_match: string, digit: string) => {
        const value = frame.args[Number(digit) - 1];
        return value === undefined ? "" : value;
      })
      .replace(/%errorlevel%/gi, () => String(frame.lastExit));
    const expanded = this.ctx.runtime.expand(positional);
    return expanded.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, "");
  }

  private async executeLine(rawLine: string, frame: BatchFrame): Promise<Flow> {
    let line = rawLine.trim();
    if (line.length === 0) {
      return { kind: "next" };
    }
    if (line.startsWith("@")) {
      line = line.slice(1).trim();
      if (line.length === 0) {
        return { kind: "next" };
      }
    }
    // Labels (`:name`) and `::` comments are never executed.
    if (line.startsWith(":")) {
      return { kind: "next" };
    }
    if (/^rem(?:\s|$)/i.test(line)) {
      return { kind: "next" };
    }

    const expanded = this.expand(line, frame);
    const words = splitWords(expanded);
    const head = words[0]?.value.toLowerCase() ?? "";

    // `echo on` / `echo off` toggle command echo; echo starts off in scripts.
    if (head === "echo" && words.length === 2) {
      const flag = words[1]?.value.toLowerCase();
      if (flag === "on" || flag === "off") {
        this.budget.echo = flag === "on";
        return { kind: "next" };
      }
    }
    if (this.budget.echo) {
      this.ctx.io.writeLine(expanded);
    }

    switch (head) {
      case "if":
        return this.executeIf(words, expanded, frame);
      case "for":
        return this.executeFor(expanded, frame);
      case "goto":
        return this.executeGoto(words, frame);
      case "call":
      case "batch":
        return this.executeCall(words, frame);
      case "exit":
        return this.executeExit(words, frame);
      default:
        // Everything else (including `set`) runs through the normal shell.
        frame.lastExit = await this.ctx.runtime.runLine(
          expanded,
          this.ctx.signal,
        );
        return { kind: "next" };
    }
  }

  private async pathExists(raw: string): Promise<boolean> {
    const normalized = this.ctx.vfs.normalize(raw, this.ctx.cwd);
    if (!normalized.ok) {
      return false;
    }
    const exists = await this.ctx.vfs.exists(normalized.value);
    return exists.ok && exists.value;
  }

  private async executeIf(
    words: Word[],
    expanded: string,
    frame: BatchFrame,
  ): Promise<Flow> {
    let index = 1;
    let negate = false;
    if (words[index]?.value.toLowerCase() === "not") {
      negate = true;
      index += 1;
    }
    const head = words[index]?.value.toLowerCase();
    let condition: boolean;

    if (head === "exist") {
      const target = words[index + 1];
      if (target === undefined || words[index + 2] === undefined) {
        return this.syntaxError(
          frame,
          "if: expected 'if [not] exist <path> <command>'",
        );
      }
      condition = await this.pathExists(target.value);
      index += 2;
    } else if (head === "errorlevel") {
      const raw = words[index + 1];
      if (
        raw === undefined ||
        !/^\d+$/.test(raw.value) ||
        words[index + 2] === undefined
      ) {
        return this.syntaxError(
          frame,
          "if: expected 'if [not] errorlevel <number> <command>'",
        );
      }
      condition = frame.lastExit >= Number(raw.value);
      index += 2;
    } else {
      const left = words[index];
      if (left === undefined) {
        return this.syntaxError(frame, "if: expected a condition");
      }
      let lhs: string;
      let rhs: string;
      const equals = left.value.indexOf("==");
      if (equals >= 0) {
        lhs = left.value.slice(0, equals);
        rhs = left.value.slice(equals + 2);
        index += 1;
      } else if (words[index + 1]?.value === "==") {
        const right = words[index + 2];
        if (right === undefined) {
          return this.syntaxError(
            frame,
            "if: expected 'if <a>==<b> <command>'",
          );
        }
        lhs = left.value;
        rhs = right.value;
        index += 3;
      } else {
        return this.syntaxError(
          frame,
          "if: expected '==', 'exist' or 'errorlevel'",
        );
      }
      condition = lhs === rhs;
    }

    if (negate) {
      condition = !condition;
    }
    const commandWord = words[index];
    if (commandWord === undefined) {
      if (!condition) {
        return { kind: "next" };
      }
      return this.syntaxError(frame, "if: missing command");
    }
    if (!condition) {
      return { kind: "next" };
    }
    return this.executeLine(expanded.slice(commandWord.start), frame);
  }

  private async executeFor(expanded: string, frame: BatchFrame): Promise<Flow> {
    const header = /^for\s+%%([A-Za-z])\s+in\s*\(/i.exec(expanded);
    if (header === null) {
      return this.syntaxError(
        frame,
        "for: expected 'for %%x in (items) do command'",
      );
    }
    const variable = (header[1] ?? "").toLowerCase();
    let inQuotes = false;
    let close = -1;
    for (let index = header[0].length; index < expanded.length; index += 1) {
      const char = expanded[index];
      if (char === '"') {
        inQuotes = !inQuotes;
        continue;
      }
      if (char === ")" && !inQuotes) {
        close = index;
        break;
      }
    }
    if (close < 0) {
      return this.syntaxError(frame, "for: missing ')'");
    }
    const items = splitItems(expanded.slice(header[0].length, close));
    const tail = /^\s+do\s+([\s\S]+)$/i.exec(expanded.slice(close + 1));
    const body = tail?.[1]?.trim() ?? "";
    if (tail === null || body.length === 0) {
      return this.syntaxError(frame, "for: expected 'do command' after ')'");
    }

    const pattern = new RegExp(`%%${variable}`, "gi");
    for (const item of items) {
      if (this.budget.stopped || this.ctx.signal?.aborted) {
        break;
      }
      const flow = await this.executeLine(
        body.replace(pattern, () => item),
        frame,
      );
      if (flow.kind !== "next") {
        return flow;
      }
    }
    return { kind: "next" };
  }

  private executeGoto(words: Word[], frame: BatchFrame): Flow {
    const raw = words[1]?.value;
    if (raw === undefined) {
      return this.syntaxError(frame, "goto: missing label");
    }
    const display = raw.replace(/^:/, "");
    const label = display.toLowerCase();
    if (label === "eof") {
      frame.pc = frame.lines.length;
      return { kind: "next" };
    }
    const target = frame.labels.get(label);
    if (target === undefined) {
      this.ctx.io.writeLine(`Label not found: ${display}`);
      frame.lastExit = 1;
      return { kind: "return", code: 1 };
    }
    frame.pc = target;
    return { kind: "next" };
  }

  private async executeCall(words: Word[], frame: BatchFrame): Promise<Flow> {
    const target = words[1]?.value;
    if (target === undefined) {
      return this.syntaxError(frame, "call: missing file or :label");
    }
    const args = words.slice(2).map((word) => word.value);
    if (target.startsWith(":")) {
      const display = target.slice(1);
      const label = display.toLowerCase();
      if (label === "eof") {
        return { kind: "return", code: frame.lastExit };
      }
      const targetIndex = frame.labels.get(label);
      if (targetIndex === undefined) {
        this.ctx.io.writeLine(`Label not found: ${display}`);
        frame.lastExit = 1;
        return { kind: "next" };
      }
      if (this.budget.depth >= MAX_BATCH_DEPTH) {
        this.fail(`Batch: call depth limit exceeded (${MAX_BATCH_DEPTH})`);
        return { kind: "exit", code: 1 };
      }
      const subroutine: BatchFrame = {
        lines: frame.lines,
        labels: frame.labels,
        label: `${frame.label}:${label}`,
        args,
        pc: targetIndex,
        lastExit: frame.lastExit,
      };
      this.budget.depth += 1;
      let code: CommandExit;
      try {
        code = await this.runFrame(subroutine);
      } finally {
        this.budget.depth -= 1;
      }
      frame.lastExit = code;
      return { kind: "next" };
    }
    frame.lastExit = await this.runFileFrame(target, args);
    return { kind: "next" };
  }

  private executeExit(words: Word[], frame: BatchFrame): Flow {
    const mode = words[1]?.value.toLowerCase();
    const parse = (raw: string): CommandExit | null =>
      /^-?\d+$/.test(raw) ? exitCodeFromNumber(Number(raw)) : null;

    if (mode === "/b") {
      const raw = words[2]?.value;
      let code = frame.lastExit;
      if (raw !== undefined) {
        const parsed = parse(raw);
        if (parsed === null) {
          return this.syntaxError(frame, `exit: invalid exit code: ${raw}`);
        }
        code = parsed;
      }
      frame.lastExit = code;
      return { kind: "return", code };
    }
    // Bare `exit` ends the whole batch chain with the given code (default 0).
    let code: CommandExit = frame.lastExit;
    if (mode !== undefined) {
      const parsed = parse(mode);
      if (parsed === null) {
        return this.syntaxError(frame, `exit: invalid exit code: ${mode}`);
      }
      code = parsed;
    }
    this.budget.stopped = true;
    this.budget.exitCode = code;
    return { kind: "exit", code };
  }
}
