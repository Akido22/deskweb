/**
 * Shared input/output plumbing for line-oriented shell utilities: reading a
 * file argument or piped stdin, splitting lines, and bounding output.
 */
import type { ShellContext } from "../shell";
import { writeVfsError } from "../format";

/** Output limits that keep large files from flooding the terminal. */
export const MAX_TEXT_OUTPUT_LINES = 1000;
export const MAX_TEXT_OUTPUT_BYTES = 64 * 1024;
/** Input files larger than this are refused with a clear message. */
export const MAX_TEXT_INPUT_BYTES = 1024 * 1024;

const encoder = new TextEncoder();

export type TextInput =
  | { ok: true; text: string; name: string | null }
  | { ok: false; reason: "usage" | "error" };

/** Split text into lines, treating CRLF/CR as newline and dropping one final newline. */
export function splitLines(text: string): string[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

/** Parse a non-negative line count for `-n`; returns null when invalid. */
export function parseLineCount(raw: string | undefined): number | null {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : null;
}

/**
 * Read input from a VFS file argument, or from piped stdin when no file is
 * given. VFS problems are printed in the standard shell format.
 */
export async function readTextInput(
  ctx: ShellContext,
  file: string | undefined,
): Promise<TextInput> {
  if (file === undefined) {
    if (ctx.stdin !== undefined) {
      return { ok: true, text: ctx.stdin, name: null };
    }
    return { ok: false, reason: "usage" };
  }
  const normalized = ctx.vfs.normalize(file, ctx.cwd);
  if (!normalized.ok) {
    writeVfsError(ctx, normalized.error);
    return { ok: false, reason: "error" };
  }
  const stat = await ctx.vfs.stat(normalized.value);
  if (!stat.ok) {
    writeVfsError(ctx, stat.error);
    return { ok: false, reason: "error" };
  }
  if (stat.value.type === "dir") {
    writeVfsError(ctx, {
      code: "E_IS_A_DIR",
      message: "Is a directory",
      path: normalized.value,
    });
    return { ok: false, reason: "error" };
  }
  if (stat.value.size > MAX_TEXT_INPUT_BYTES) {
    ctx.io.writeLine(
      `File is too large for this command (limit ${MAX_TEXT_INPUT_BYTES} bytes): ${normalized.value.toUpperCase()}`,
    );
    return { ok: false, reason: "error" };
  }
  const content = await ctx.vfs.readFile(normalized.value);
  if (!content.ok) {
    writeVfsError(ctx, content.error);
    return { ok: false, reason: "error" };
  }
  return { ok: true, text: content.value, name: normalized.value };
}

/**
 * Line- and byte-bounded writer. Once a limit would be exceeded it prints a
 * single truncation notice and ignores further lines.
 */
export class BoundedOutput {
  private lines = 0;
  private bytes = 0;
  private stopped = false;

  constructor(
    private readonly ctx: ShellContext,
    private readonly maxLines = MAX_TEXT_OUTPUT_LINES,
    private readonly maxBytes = MAX_TEXT_OUTPUT_BYTES,
  ) {}

  /** True after a limit was hit and the notice was printed. */
  get truncated(): boolean {
    return this.stopped;
  }

  /** Write one line; returns false once the output limit has been reached. */
  writeLine(line: string): boolean {
    if (this.stopped) {
      return false;
    }
    const size = encoder.encode(line).length + 1;
    if (this.lines >= this.maxLines || this.bytes + size > this.maxBytes) {
      this.stopped = true;
      this.ctx.io.writeLine(
        `... output truncated (limit: ${this.maxLines} lines or ${this.maxBytes} bytes)`,
      );
      return false;
    }
    this.ctx.io.writeLine(line);
    this.lines += 1;
    this.bytes += size;
    return true;
  }
}
