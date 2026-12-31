import type { AppRegistry, SystemApi } from "../kernel/apps";
import { ROOT_PATH, type Vfs } from "../vfs";
import { defaultCommandRegistry } from "./commands";
import type {
  CommandDefinition,
  CommandPermission,
  CommandRegistry,
} from "./commands/registry";
import { CommandHistory } from "./history";
import { permissionDeniedMessage } from "./permissions";
import { parseLine, type ParsedCommand, type ParseError } from "./parser";
import { loadShellState, saveShellState } from "./state";
import { BackgroundTasks } from "./tasks";
import type { KeyEvent, TerminalIO } from "./terminalio";

export type ShellMode = "fullscreen" | "windowed";
export type CommandExit = 0 | 1;

export type CommandHandler = (
  ctx: ShellContext,
  args: string[],
  redirect?: string,
) => Promise<CommandExit>;

/** Shell hooks for commands that need to run lines or expand variables. */
export interface ShellRuntime {
  /** Run one line through the full shell grammar without recording history. */
  runLine(line: string, signal?: AbortSignal): Promise<CommandExit>;
  /** Expand %VAR% references using the current shell environment. */
  expand(text: string): string;
}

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
  /** Text supplied by the previous pipeline stage, when present. */
  stdin?: string;
  /** Environment variables shared through persisted shell state; names are uppercase. */
  variables: Map<string, string>;
  /** Command aliases shared through persisted shell state; names are lowercase. */
  aliases: Map<string, string>;
  /** Command metadata and handlers used to resolve and run commands. */
  registry: CommandRegistry;
  /** Whether the user granted a permission declared by a command. */
  hasPermission(permission: CommandPermission): boolean;
  /** Window-manager system services; absent until the host wires them. */
  system?: SystemApi;
  /** Shell hooks for batch scripts and other line-level features. */
  runtime: ShellRuntime;
  /** Background tasks started with `start /b`; they belong to this shell. */
  tasks: BackgroundTasks;
  /** Abort signal for background invocations; foreground commands have none. */
  signal?: AbortSignal;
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
  /** Command registry to use instead of the built-in one. */
  registry?: CommandRegistry;
  /**
   * Permission gate consulted before a command that declares permissions
   * runs. The default denies every permission.
   */
  permissionCheck?: (permission: CommandPermission) => boolean;
  /** Window-manager system services for tasklist, taskkill and start. */
  system?: SystemApi;
}

type ResolvedCommand =
  { ok: true; command: ParsedCommand } | { ok: false; message: string };

interface CapturedIO {
  io: TerminalIO;
  output(): string;
}

const MAX_VARIABLE_EXPANSIONS = 8;
const VARIABLE_PATTERN = /%([A-Za-z_][A-Za-z0-9_]*)%/g;

function parserErrorMessage(error: ParseError): string {
  switch (error.code) {
    case "E_UNCLOSED_QUOTE":
      return "Unclosed quote";
    case "E_EMPTY_REDIRECT":
      return "Missing redirect target";
    case "E_EMPTY_COMMAND":
      return error.message;
    case "E_LINE_TOO_LONG":
      return "Line too long (maximum 1024 characters)";
  }
}

function commonPrefix(values: readonly string[]): string {
  const first = values[0];
  if (first === undefined) {
    return "";
  }
  let prefix = first;
  for (const value of values.slice(1)) {
    let index = 0;
    while (
      index < prefix.length &&
      index < value.length &&
      prefix[index]?.toLowerCase() === value[index]?.toLowerCase()
    ) {
      index += 1;
    }
    prefix = prefix.slice(0, index);
    if (prefix.length === 0) {
      break;
    }
  }
  return prefix;
}

/**
 * DOS-like REPL shared by the fullscreen shell and the Terminal app.
 */
export class Shell {
  readonly context: ShellContext;
  private started = false;
  private readonly tasks: BackgroundTasks;

  constructor(options: ShellOptions) {
    const cwdResult = options.vfs.normalize(
      options.cwd ?? ROOT_PATH,
      ROOT_PATH,
    );
    const initialCwd = cwdResult.ok ? cwdResult.value : ROOT_PATH;

    const variables = new Map<string, string>();
    const aliases = new Map<string, string>();
    variables.set("PATH", "C:\\DESKWEB");
    const persisted = loadShellState();
    for (const [name, value] of persisted.variables) {
      variables.set(name, value);
    }
    for (const [name, value] of persisted.aliases) {
      aliases.set(name, value);
    }
    variables.set("CD", initialCwd.toUpperCase());

    this.tasks = new BackgroundTasks((line, signal) =>
      this.executeScriptLine(line, signal),
    );

    this.context = {
      vfs: options.vfs,
      io: options.io,
      cwd: initialCwd,
      setCwd: (path: string) => {
        this.context.cwd = path;
        this.context.variables.set("CD", path.toUpperCase());
      },
      history: options.history ?? new CommandHistory(),
      apps: options.apps,
      mode: options.mode ?? "fullscreen",
      requestWinMode: options.requestWinMode ?? (() => undefined),
      requestExit: options.requestExit ?? (() => undefined),
      variables,
      aliases,
      registry: options.registry ?? defaultCommandRegistry,
      hasPermission: options.permissionCheck ?? (() => false),
      system: options.system,
      runtime: {
        runLine: (line, signal) => this.executeScriptLine(line, signal),
        expand: (text) => this.expandVariables(text),
      },
      tasks: this.tasks,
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
    this.tasks.stopAll();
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
      await this.runCommands(parsed.commands);
    } catch (error) {
      this.context.io.writeLine(
        `Shell error: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.context.variables.set("CD", this.context.cwd.toUpperCase());
      saveShellState({
        variables: this.context.variables,
        aliases: this.context.aliases,
      });
      this.context.history.resetNavigation();
    }
  }

  /**
   * Execute one line for a batch script or background task: the same grammar,
   * pipes and redirection, no history, and the last exit code is returned.
   */
  async executeScriptLine(
    line: string,
    signal?: AbortSignal,
  ): Promise<CommandExit> {
    if (line.trim().length === 0) {
      return 0;
    }
    try {
      const parsed = parseLine(line);
      if (parsed.errors.length > 0) {
        for (const error of parsed.errors) {
          this.context.io.writeLine(parserErrorMessage(error));
        }
        return 1;
      }
      return await this.runCommands(parsed.commands, signal);
    } catch (error) {
      this.context.io.writeLine(
        `Shell error: ${error instanceof Error ? error.message : String(error)}`,
      );
      return 1;
    }
  }

  /** Run parsed commands separated by `;`/`&&` and pipelines; returns the last exit code. */
  private async runCommands(
    commands: ParsedCommand[],
    signal?: AbortSignal,
  ): Promise<CommandExit> {
    let lastExit: CommandExit = 0;
    let index = 0;
    while (index < commands.length) {
      const command = commands[index];
      if (command === undefined) {
        break;
      }

      let pipelineEnd = index;
      while (
        pipelineEnd + 1 < commands.length &&
        commands[pipelineEnd + 1]?.operator === "|"
      ) {
        pipelineEnd += 1;
      }

      if (command.operator === "&&" && lastExit !== 0) {
        lastExit = 1;
        index = pipelineEnd + 1;
        continue;
      }

      if (pipelineEnd === index) {
        lastExit = await this.executeCommand(command, signal);
      } else {
        lastExit = await this.executePipeline(
          commands.slice(index, pipelineEnd + 1),
          signal,
        );
      }
      index = pipelineEnd + 1;
    }
    return lastExit;
  }

  /**
   * Complete the current word (Tab): command name or alias in the first word,
   * otherwise a path relative to cwd. Multiple matches are printed and the
   * longest common prefix is inserted when it improves the line.
   */
  async completeLine(line: string): Promise<string> {
    const lastSpace = Math.max(line.lastIndexOf(" "), line.lastIndexOf("\t"));
    const tokenStart = lastSpace + 1;
    const token = line.slice(tokenStart);
    const beforeToken = line.slice(0, tokenStart).trim();

    // First word: canonical command names, registry aliases and user aliases.
    if (beforeToken.length === 0) {
      return this.completeWords(line, tokenStart, this.completionNames());
    }

    // Later words: the completion kind comes from the command registry.
    const commandName = beforeToken.split(/\s+/)[0]?.toLowerCase() ?? "";
    const completion = this.context.registry.get(commandName)?.completion;
    if (
      token.startsWith("-") &&
      completion?.options !== undefined &&
      completion.options.length > 0
    ) {
      return this.completeWords(line, tokenStart, completion.options);
    }
    const kind = completion?.args ?? "path";
    if (kind === "none") {
      return line;
    }
    if (kind === "command") {
      return this.completeWords(line, tokenStart, this.completionNames());
    }

    const lastBackslash = token.lastIndexOf("\\");
    const lastSlash = token.lastIndexOf("/");
    const separatorIndex = Math.max(lastBackslash, lastSlash);
    const hasSeparator = separatorIndex >= 0;
    const separator = lastSlash > lastBackslash ? "/" : "\\";
    const basePrefix = hasSeparator ? token.slice(separatorIndex + 1) : token;

    let directoryPart = hasSeparator ? token.slice(0, separatorIndex) : ".";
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
    const matches = entriesResult.value.filter(
      (entry) =>
        entry.name.toLowerCase().startsWith(loweredPrefix) &&
        (kind !== "directory" || entry.type === "dir"),
    );
    if (matches.length === 0) {
      return line;
    }
    if (matches.length > 1) {
      const names = matches.map((entry) => entry.name);
      this.context.io.writeLine(names.join("  "));
      const shared = commonPrefix(names);
      if (shared.length > basePrefix.length) {
        const prefix = hasSeparator ? token.slice(0, separatorIndex + 1) : "";
        return `${line.slice(0, tokenStart)}${prefix}${shared}`;
      }
      return line;
    }

    const match = matches[0];
    if (!match) {
      return line;
    }
    const prefix = hasSeparator ? token.slice(0, separatorIndex + 1) : "";
    return `${line.slice(0, tokenStart)}${prefix}${match.name} `;
  }

  /** Command names and aliases offered in the first word and by `help`/`which`-style arguments. */
  private completionNames(): string[] {
    return Array.from(
      new Set([
        ...this.context.registry.completionNames(),
        ...this.context.aliases.keys(),
      ]),
    ).sort();
  }

  /** Complete one word from a flat candidate list, printing ambiguous matches. */
  private completeWords(
    line: string,
    tokenStart: number,
    candidates: readonly string[],
  ): string {
    const token = line.slice(tokenStart);
    const prefix = token.toLowerCase();
    const matches = candidates.filter((candidate) =>
      candidate.toLowerCase().startsWith(prefix),
    );
    if (matches.length === 1) {
      return `${line.slice(0, tokenStart)}${matches[0]} `;
    }
    if (matches.length > 1) {
      this.context.io.writeLine(matches.join("  "));
      const shared = commonPrefix(matches);
      if (shared.length > prefix.length) {
        return `${line.slice(0, tokenStart)}${shared}`;
      }
    }
    return line;
  }

  private readonly handleLine = (line: string): void => {
    void (async () => {
      await this.executeLine(line);
      this.context.io.refreshPrompt?.();
    })();
  };

  private readonly handleKey = (event: KeyEvent): void => {
    const io = this.context.io;

    if (event.ctrlKey && event.shiftKey) {
      const key = event.key.toLowerCase();
      if (key === "c") {
        event.preventDefault();
        io.copySelection?.();
        return;
      }
      if (key === "v") {
        event.preventDefault();
        void io.pasteClipboard?.();
        return;
      }
    }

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

  private createCapturedIO(): CapturedIO {
    const chunks: string[] = [];
    const io: TerminalIO = {
      write: (text: string) => {
        chunks.push(text);
      },
      writeLine: (text: string) => {
        chunks.push(`${text}\n`);
      },
      clear: () => undefined,
      onLine: (lineHandler) => {
        this.context.io.onLine(lineHandler);
      },
      onKey: (keyHandler) => {
        this.context.io.onKey?.(keyHandler);
      },
    };
    return { io, output: () => chunks.join("") };
  }

  private makeContext(
    io: TerminalIO,
    stdin: string | undefined,
    signal?: AbortSignal,
  ): ShellContext {
    const context: ShellContext = { ...this.context, io };
    if (stdin !== undefined) {
      context.stdin = stdin;
    }
    if (signal !== undefined) {
      context.signal = signal;
    }
    return context;
  }

  private expandVariables(text: string): string {
    let current = text;
    for (let pass = 0; pass < MAX_VARIABLE_EXPANSIONS; pass += 1) {
      if (!current.includes("%")) {
        break;
      }
      let changed = false;
      const next = current.replace(
        VARIABLE_PATTERN,
        (match: string, name: string) => {
          const value = this.context.variables.get(name.toUpperCase());
          if (value === undefined) {
            return match;
          }
          if (value !== match) {
            changed = true;
          }
          return value;
        },
      );
      current = next;
      if (!changed) {
        break;
      }
    }
    return current;
  }

  private resolveAliases(
    command: ParsedCommand,
    stack: ReadonlySet<string>,
  ): ResolvedCommand {
    const alias = this.context.aliases.get(command.name);
    if (alias === undefined) {
      return { ok: true, command };
    }
    if (stack.has(command.name)) {
      return {
        ok: false,
        message: `Alias recursion detected: ${command.name}`,
      };
    }

    const parsed = parseLine(alias);
    if (parsed.errors.length > 0 || parsed.commands.length !== 1) {
      return { ok: false, message: `Invalid alias: ${command.name}` };
    }
    const aliasCommand = parsed.commands[0];
    if (aliasCommand === undefined) {
      return { ok: false, message: `Invalid alias: ${command.name}` };
    }

    const nextStack = new Set(stack);
    nextStack.add(command.name);

    const combined: ParsedCommand = {
      name: aliasCommand.name,
      args: [...aliasCommand.args, ...command.args],
      raw: command.raw,
    };
    const redirect = aliasCommand.redirect ?? command.redirect;
    if (redirect !== undefined) {
      combined.redirect = redirect;
    }
    return this.resolveAliases(combined, nextStack);
  }

  private prepareCommand(command: ParsedCommand): ResolvedCommand {
    const resolved = this.resolveAliases(command, new Set());
    if (!resolved.ok) {
      return resolved;
    }
    const prepared: ParsedCommand = {
      name: resolved.command.name,
      args: resolved.command.args.map((arg) => this.expandVariables(arg)),
      raw: resolved.command.raw,
    };
    if (resolved.command.redirect !== undefined) {
      prepared.redirect = this.expandVariables(resolved.command.redirect);
    }
    if (resolved.command.operator !== undefined) {
      prepared.operator = resolved.command.operator;
    }
    return { ok: true, command: prepared };
  }

  private async writeRedirectOutput(
    redirect: string,
    output: string,
    exit: CommandExit,
  ): Promise<CommandExit> {
    const targetResult = this.context.vfs.normalize(redirect, this.context.cwd);
    if (!targetResult.ok) {
      this.flushCaptured(output);
      this.context.io.writeLine(
        `Cannot write to ${redirect}: ${targetResult.error.code}`,
      );
      return 1;
    }

    const writeResult = await this.context.vfs.writeFile(
      targetResult.value,
      output,
    );
    if (!writeResult.ok) {
      this.flushCaptured(output);
      this.context.io.writeLine(
        `Cannot write to ${redirect}: ${writeResult.error.code}`,
      );
      return 1;
    }
    return exit;
  }

  private async executeCommand(
    command: ParsedCommand,
    signal?: AbortSignal,
  ): Promise<CommandExit> {
    const prepared = this.prepareCommand(command);
    if (!prepared.ok) {
      this.context.io.writeLine(prepared.message);
      return 1;
    }
    const effective = prepared.command;

    const definition = this.context.registry.get(effective.name);
    if (!definition) {
      this.context.io.writeLine(`Bad command or file name: ${effective.name}`);
      return 1;
    }
    const denial = this.permissionDenial(definition);
    if (denial !== undefined) {
      this.context.io.writeLine(denial);
      return 1;
    }
    const handler = definition.handler;

    if (effective.redirect === undefined) {
      return this.invokeHandler(
        handler,
        this.makeContext(this.context.io, undefined, signal),
        effective.args,
        undefined,
      );
    }

    const captured = this.createCapturedIO();
    const commandContext = this.makeContext(captured.io, undefined, signal);
    const exit = await this.invokeHandler(
      handler,
      commandContext,
      effective.args,
      effective.redirect,
    );
    return this.writeRedirectOutput(
      effective.redirect,
      captured.output(),
      exit,
    );
  }

  private async executePipeline(
    stages: ParsedCommand[],
    signal?: AbortSignal,
  ): Promise<CommandExit> {
    let stdin: string | undefined;
    let lastExit: CommandExit = 0;

    for (let index = 0; index < stages.length; index += 1) {
      const stage = stages[index];
      if (stage === undefined) {
        continue;
      }
      const prepared = this.prepareCommand(stage);
      if (!prepared.ok) {
        this.context.io.writeLine(prepared.message);
        return 1;
      }
      const effective = prepared.command;

      const definition = this.context.registry.get(effective.name);
      if (!definition) {
        this.context.io.writeLine(
          `Bad command or file name: ${effective.name}`,
        );
        return 1;
      }
      const denial = this.permissionDenial(definition);
      if (denial !== undefined) {
        this.context.io.writeLine(denial);
        return 1;
      }
      const handler = definition.handler;

      const isLast = index === stages.length - 1;
      if (isLast && effective.redirect === undefined) {
        lastExit = await this.invokeHandler(
          handler,
          this.makeContext(this.context.io, stdin, signal),
          effective.args,
          undefined,
        );
        continue;
      }

      const captured = this.createCapturedIO();
      const exit = await this.invokeHandler(
        handler,
        this.makeContext(captured.io, stdin, signal),
        effective.args,
        effective.redirect,
      );
      const output = captured.output();
      if (effective.redirect !== undefined) {
        lastExit = await this.writeRedirectOutput(
          effective.redirect,
          output,
          exit,
        );
        stdin = "";
      } else {
        lastExit = exit;
        stdin = output;
      }
    }

    return lastExit;
  }

  private permissionDenial(definition: CommandDefinition): string | undefined {
    for (const permission of definition.permissions ?? []) {
      if (!this.context.hasPermission(permission)) {
        return permissionDeniedMessage(definition.name, permission);
      }
    }
    return undefined;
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
    this.context.io.write(output.endsWith("\n") ? output : `${output}\n`);
  }
}
