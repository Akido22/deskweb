/**
 * DOS-shell line parser (SHELL_SPEC §2–3).
 */

export const MAX_LINE_LENGTH = 1024;

export interface ParsedCommand {
  /** Command name in lowercase. */
  name: string;
  /** Arguments without quotes; original argument casing is preserved. */
  args: string[];
  /** Redirect target after `>` (not normalized here). */
  redirect?: string;
  /** Original command fragment, trimmed. */
  raw: string;
}

export type ParseErrorCode =
  | "E_UNCLOSED_QUOTE"
  | "E_EMPTY_REDIRECT"
  | "E_LINE_TOO_LONG";

export interface ParseError {
  code: ParseErrorCode;
  message: string;
}

export interface ParseResult {
  commands: ParsedCommand[];
  errors: ParseError[];
}

type QuotedResult =
  | { ok: true; value: string; next: number }
  | { ok: false; error: ParseError };

function isWhitespace(char: string): boolean {
  return char === " " || char === "\t";
}

function parseQuoted(line: string, start: number): QuotedResult {
  let index = start + 1;
  let value = "";

  while (index < line.length) {
    const char = line[index] ?? "";
    if (char === "\\" && line[index + 1] === '"') {
      value += '"';
      index += 2;
      continue;
    }
    if (char === '"') {
      return { ok: true, value, next: index + 1 };
    }
    value += char;
    index += 1;
  }

  return {
    ok: false,
    error: { code: "E_UNCLOSED_QUOTE", message: "Unclosed quote" },
  };
}

function parseError(code: ParseErrorCode, message: string): ParseResult {
  return { commands: [], errors: [{ code, message }] };
}

/**
 * Parse one shell line into all `;`-separated commands.
 * Any parse error yields an empty `commands` array and populated `errors`.
 */
export function parseLine(line: string): ParseResult {
  if (line.length > MAX_LINE_LENGTH) {
    return parseError(
      "E_LINE_TOO_LONG",
      `Line too long (maximum ${MAX_LINE_LENGTH} characters)`,
    );
  }

  const commands: ParsedCommand[] = [];
  let index = 0;

  while (true) {
    while (index < line.length && isWhitespace(line[index] ?? "")) {
      index += 1;
    }
    if (index >= line.length) {
      break;
    }
    if (line[index] === ";") {
      index += 1;
      continue;
    }

    const commandStart = index;
    const words: string[] = [];
    let redirect: string | undefined;
    let commandEnd = line.length;

    while (index < line.length) {
      while (index < line.length && isWhitespace(line[index] ?? "")) {
        index += 1;
      }
      if (index >= line.length) {
        commandEnd = line.length;
        break;
      }

      const char = line[index] ?? "";
      if (char === ";") {
        commandEnd = index;
        index += 1;
        break;
      }

      if (char === ">") {
        index += 1;
        while (index < line.length && isWhitespace(line[index] ?? "")) {
          index += 1;
        }
        if (
          index >= line.length ||
          line[index] === ";" ||
          line[index] === ">"
        ) {
          return parseError(
            "E_EMPTY_REDIRECT",
            "Missing redirect target",
          );
        }

        let pathValue: string;
        if (line[index] === '"') {
          const quoted = parseQuoted(line, index);
          if (!quoted.ok) {
            return { commands: [], errors: [quoted.error] };
          }
          pathValue = quoted.value;
          index = quoted.next;
        } else {
          const pathStart = index;
          while (
            index < line.length &&
            !isWhitespace(line[index] ?? "") &&
            line[index] !== ";" &&
            line[index] !== ">"
          ) {
            index += 1;
          }
          pathValue = line.slice(pathStart, index);
        }

        if (pathValue.length === 0) {
          return parseError(
            "E_EMPTY_REDIRECT",
            "Missing redirect target",
          );
        }
        if (redirect !== undefined) {
          return parseError(
            "E_EMPTY_REDIRECT",
            "Multiple redirects are not supported",
          );
        }
        redirect = pathValue;
        continue;
      }

      if (char === '"') {
        const quoted = parseQuoted(line, index);
        if (!quoted.ok) {
          return { commands: [], errors: [quoted.error] };
        }
        words.push(quoted.value);
        index = quoted.next;
        continue;
      }

      const wordStart = index;
      while (
        index < line.length &&
        !isWhitespace(line[index] ?? "") &&
        line[index] !== '"' &&
        line[index] !== ">" &&
        line[index] !== ";"
      ) {
        index += 1;
      }
      if (index > wordStart) {
        words.push(line.slice(wordStart, index));
      } else {
        // Defensive guard against an unexpected character.
        index += 1;
      }
    }

    if (words.length > 0 || redirect !== undefined) {
      const command: ParsedCommand = {
        name: (words[0] ?? "").toLowerCase(),
        args: words.slice(1),
        raw: line.slice(commandStart, commandEnd).trim(),
      };
      if (redirect !== undefined) {
        command.redirect = redirect;
      }
      commands.push(command);
    }
  }

  return { commands, errors: [] };
}
