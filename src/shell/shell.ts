import type { AppRegistry } from "../kernel/apps";
import { ROOT_PATH, type Vfs } from "../vfs";
import { getCommand, getCommandNames } from "./commands";
import { CommandHistory } from "./history";
import {
  parseLine,
  type ParsedCommand,
  type ParseError,
} from "./parser";
import type { KeyEvent, TerminalIO } from "./terminalio";

export type ShellMode = "fullscreen" | "windowed";
export type CommandExit = 0 | 1;

export type CommandHandler = (
  ctx: ShellContext,
  args: string[],
  redirect?: string,
) => Promise<CommandExit>;

export interface ShellContext {
  vfs: Vfs;
  io: TerminalIO;
  cwd: string;
  setCwd(path: string): void;
  history: CommandHistory;
  apps: AppRegistry;
  mode: ShellMode;
  requestWinMode(): void;
  requestExit(): void;
}

export interface ShellStartOptions {
  mode?: ShellMode;
}

export interface ShellOptions {
  vfs: Vfs;
  io: TerminalIO;
  apps: AppRegistry;
  history?: CommandHistory;
  cwd?: string;
  mode?: ShellMode;
  requestWinMode?: () => void;
  requestExit?: () => void;
}

function parserErrorMessage(error: ParseError): string {
  switch (error.code) {
    case "E_UNCLOSED_QUOTE":
      return "Unclosed quote";
    case "E_EMPTY_REDIRECT":
      return "Missing redirect target";
    case "E_LINE_TOO_LONG":
      return "Line too long (maximum 1024 characters)";
  }
}

/**
 * DOS-like REPL shared by the fullscreen shell and the Terminal app.
 */
export class Shell {
  readonly context: ShellContext;
  private started = false;

  constructor(options: ShellOptions) {
    const cwdResult = options.vfs.normalize(
      options.cwd ?? ROOT_PATH,
      ROOT_PATH,
    );
    const initialCwd = cwdResult.ok ? cwdResult.value : ROOT_PATH;

    this.context = {
      vfs: options.vfs,
      io: options.io,
      cwd: initialCwd,
      setCwd: (path: string) => {
        this.context.cwd = path;
      },
      history: options.history ?? new CommandHistory(),
      apps: options.apps,
      mode: options.mode ?? "fullscreen",
      requestWinMode: options.requestWinMode ?? (() => undefined),
      requestExit: options.requestExit ?? (() => undefined),
    };
  }

  /** Begin accepting input through the configured TerminalIO. */
  start(options: ShellStartOptions = {}): void {
    if (options.mode !== undefined) {
      this.context.mode = options.mode;
    }
    if (this.started) {
      this.context.io.refreshPrompt?.();
      return;
    }
    this.started = true;
    this.context.io.onLine(this.handleLine);
    this.context.io.onKey?.(this.handleKey);
    this.context.io.refreshPrompt?.();
  }

  /** Stop accepting input and detach from the IO where possible. */
  dispose(): void {
    if (!this.started) {
      return;
    }
    this.started = false;
    this.context.io.offLine?.(this.handleLine);
    this.context.io.offKey?.(this.handleKey);
  }

  /** Current DOS-style prompt, based on the normalized cwd. */
  getPrompt(): string {
    return `${this.context.cwd.toUpperCase()}> `;
  }

  /**
   * Execute one input line. Parse errors are printed and not added to history.
   */
  async executeLine(line: string): Promise<void> {
    if (line.trim().length === 0) {
      return;
    }

    try {
      const parsed = parseLine(line);
      if (parsed.errors.length > 0) {
        for (const error of parsed.errors) {
          this.context.io.writeLine(parserErrorMessage(error));
        }
        return;
      }

      this.context.history.add(line);
      for (const command of parsed.commands) {
        await this.executeCommand(command);
      }
    } catch (error) {
      this.context.io.writeLine(
        `Shell error: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.context.history.resetNavigation();
    }
  }

  /**
   * Complete the current word (Tab): command name in the first word,
   * otherwise a path relative to cwd. Multiple matches are printed.
   */
  async completeLine(line: string): Promise<string> {
    const lastSpace = Math.max(line.lastIndexOf(" "), line.lastIndexOf("\t"));
    const tokenStart = lastSpace + 1;
    const token = line.slice(tokenStart);
    const beforeToken = line.slice(0, tokenStart).trim();

    if (beforeToken.length === 0) {
      const prefix = token.toLowerCase();
      const matches = getCommandNames().filter((name) =>
        name.startsWith(prefix),
      );
      if (matches.length === 1) {
        return `${line.slice(0, tokenStart)}${matches[0]} `;
      }
      if (matches.length > 1) {
        this.context.io.writeLine(matches.join("  "));
      }
      return line;
    }

    const lastBackslash = token.lastIndexOf("\\");
    const lastSlash = token.lastIndexOf("/");
    const separatorIndex = Math.max(lastBackslash, lastSlash);
    const hasSeparator = separatorIndex >= 0;
    const separator = lastSlash > lastBackslash ? "/" : "\\";
    const basePrefix = hasSeparator ? token.slice(separatorIndex + 1) : token;

    let directoryPart = hasSeparator
      ? token.slice(0, separatorIndex)
      : ".";
    if (hasSeparator && /^[A-Za-z]:$/.test(directoryPart)) {
      directoryPart += separator;
    }

    const directoryResult = this.context.vfs.normalize(
      directoryPart,
      this.context.cwd,
    );
    if (!directoryResult.ok) {
      return line;
    }
    const entriesResult = await this.context.vfs.ls(directoryResult.value);
    if (!entriesResult.ok) {
      return line;
    }

    const loweredPrefix = basePrefix.toLowerCase();
    const matches = entriesResult.value.filter((entry) =>
      entry.name.toLowerCase().startsWith(loweredPrefix),
    );
    if (matches.length === 0) {
      return line;
    }
    if (matches.length > 1) {
      this.context.io.writeLine(
        matches.map((entry) => entry.name).join("  "),
      );
      return line;
    }

    const match = matches[0];
    if (!match) {
      return line;
    }
    const prefix = hasSeparator
      ? token.slice(0, separatorIndex + 1)
      : "";
    return `${line.slice(0, tokenStart)}${prefix}${match.name} `;
  }

  private readonly handleLine = (line: string): void => {
    void (async () => {
      await this.executeLine(line);
      this.context.io.refreshPrompt?.();
    })();
  };

  private readonly handleKey = (event: KeyEvent): void => {
    const io = this.context.io;

    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
      if (!io.setInputLine) {
        return;
      }
      event.preventDefault();
      io.setInputLine(
        event.key === "ArrowUp"
          ? this.context.history.up()
          : this.context.history.down(),
      );
      return;
    }

    if (event.key === "Tab") {
      event.preventDefault();
      if (!io.getInputLine || !io.setInputLine) {
        return;
      }
      const currentLine = io.getInputLine();
      void this.completeLine(currentLine)
        .then((completed) => {
          if (completed !== currentLine) {
            io.setInputLine?.(completed);
          }
        })
        .catch((error: unknown) => {
          console.warn(
            `[shell] Completion failed: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
    }
  };

  private async executeCommand(command: ParsedCommand): Promise<void> {
    const handler = getCommand(command.name);
    if (!handler) {
      this.context.io.writeLine(
        `Bad command or file name: ${command.name}`,
      );
      return;
    }

    if (command.redirect === undefined) {
      await this.invokeHandler(
        handler,
        this.context,
        command.args,
        undefined,
      );
      return;
    }

    const captured: string[] = [];
    const captureIO: TerminalIO = {
      write: (text: string) => {
        captured.push(text);
      },
      writeLine: (text: string) => {
        captured.push(`${text}\n`);
      },
      clear: () => undefined,
      onLine: (lineHandler) => {
        this.context.io.onLine(lineHandler);
      },
      onKey: (keyHandler) => {
        this.context.io.onKey?.(keyHandler);
      },
    };
    const commandContext: ShellContext = {
      ...this.context,
      io: captureIO,
    };

    await this.invokeHandler(
      handler,
      commandContext,
      command.args,
      command.redirect,
    );

    const output = captured.join("");
    const targetResult = this.context.vfs.normalize(
      command.redirect,
      this.context.cwd,
    );
    if (!targetResult.ok) {
      this.flushCaptured(output);
      this.context.io.writeLine(
        `Cannot write to ${command.redirect}: ${targetResult.error.code}`,
      );
      return;
    }

    const writeResult = await this.context.vfs.writeFile(
      targetResult.value,
      output,
    );
    if (!writeResult.ok) {
      this.flushCaptured(output);
      this.context.io.writeLine(
        `Cannot write to ${command.redirect}: ${writeResult.error.code}`,
      );
    }
  }

  private async invokeHandler(
    handler: CommandHandler,
    ctx: ShellContext,
    args: string[],
    redirect: string | undefined,
  ): Promise<CommandExit> {
    try {
      return await handler(ctx, args, redirect);
    } catch (error) {
      ctx.io.writeLine(
        `Command failed: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 1;
    }
  }

  private flushCaptured(output: string): void {
    if (output.length === 0) {
      return;
    }
    this.context.io.write(
      output.endsWith("\n") ? output : `${output}\n`,
    );
  }
}
