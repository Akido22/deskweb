import type { CommandHandler } from "../shell";

/** Permissions the shell checks before a command handler runs. */
export type CommandPermission = "network";

/** Help grouping for commands. */
export type CommandCategory =
  "shell" | "files" | "text" | "system" | "network" | "scripts" | "apps";

/** Categories in the order they appear in help. */
export const COMMAND_CATEGORY_ORDER: readonly CommandCategory[] = [
  "shell",
  "files",
  "text",
  "system",
  "network",
  "scripts",
  "apps",
];

/** Human-readable English titles used by help output. */
export const COMMAND_CATEGORY_TITLES: Readonly<
  Record<CommandCategory, string>
> = {
  shell: "Shell",
  files: "Files",
  text: "Text and data",
  system: "System",
  network: "Network",
  scripts: "Scripts and background tasks",
  apps: "Applications and windows",
};

/** What Tab completion offers for a positional argument. */
export type CompletionKind = "path" | "directory" | "command" | "none";

export interface CommandCompletion {
  /** Completion for positional arguments; defaults to "path". */
  args?: CompletionKind;
  /** Option tokens offered while the argument starts with "-". */
  options?: readonly string[];
}

/** Command metadata shared by help, which, completion and usage messages. */
export interface CommandMetadata {
  /** Canonical lower-case command name. */
  name: string;
  /** Other lower-case names that execute the same command. */
  aliases?: readonly string[];
  /** One-line description shown by help and which. */
  summary: string;
  /** Full invocation, starting with the canonical name. */
  usage: string;
  category: CommandCategory;
  /** Permissions checked by the shell before the handler runs. */
  permissions?: readonly CommandPermission[];
  completion?: CommandCompletion;
}

/** Metadata plus the executable handler. */
export interface CommandDefinition extends CommandMetadata {
  handler: CommandHandler;
}

export interface CommandGroup<T extends CommandMetadata = CommandMetadata> {
  category: CommandCategory;
  commands: T[];
}

const NAME_PATTERN = /^[a-z][a-z0-9_.-]*$/;
const PERMISSION_VALUES: ReadonlySet<string> = new Set<CommandPermission>([
  "network",
]);

function assertMetadata(metadata: CommandMetadata): void {
  if (!NAME_PATTERN.test(metadata.name)) {
    throw new Error(`Invalid command name: ${metadata.name}`);
  }
  if (metadata.summary.trim().length === 0) {
    throw new Error(`Command ${metadata.name} has no summary`);
  }
  if (
    metadata.usage !== metadata.name &&
    !metadata.usage.startsWith(`${metadata.name} `)
  ) {
    throw new Error(
      `Usage for ${metadata.name} must start with the command name`,
    );
  }
  for (const alias of metadata.aliases ?? []) {
    if (!NAME_PATTERN.test(alias) || alias === metadata.name) {
      throw new Error(`Invalid alias for ${metadata.name}: ${alias}`);
    }
  }
  for (const permission of metadata.permissions ?? []) {
    if (!PERMISSION_VALUES.has(permission)) {
      throw new Error(`Unknown permission for ${metadata.name}: ${permission}`);
    }
  }
}

/**
 * Lookup tables over command metadata. Canonical names and aliases resolve to
 * the same definition; listing helpers only return canonical names.
 */
export class CommandCatalog<T extends CommandMetadata = CommandMetadata> {
  protected readonly definitionsByName = new Map<string, T>();
  protected readonly definitionsByAlias = new Map<string, T>();
  private readonly ordered: readonly T[];

  constructor(entries: readonly T[]) {
    for (const entry of entries) {
      assertMetadata(entry);
      if (this.definitionsByName.has(entry.name)) {
        throw new Error(`Duplicate command definition: ${entry.name}`);
      }
      this.definitionsByName.set(entry.name, entry);
    }
    for (const entry of entries) {
      for (const alias of entry.aliases ?? []) {
        if (
          this.definitionsByName.has(alias) ||
          this.definitionsByAlias.has(alias)
        ) {
          throw new Error(`Duplicate command alias: ${alias}`);
        }
        this.definitionsByAlias.set(alias, entry);
      }
    }
    this.ordered = [...entries].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }

  /** Canonical definition or alias target for a name. */
  get(name: string): T | undefined {
    return (
      this.definitionsByName.get(name) ?? this.definitionsByAlias.get(name)
    );
  }

  /** Canonical name for a command or alias, or undefined when unknown. */
  resolveName(name: string): string | undefined {
    return this.get(name)?.name;
  }

  /** True when the name is a registered alias rather than a canonical command. */
  isAlias(name: string): boolean {
    return (
      !this.definitionsByName.has(name) && this.definitionsByAlias.has(name)
    );
  }

  /** All definitions in alphabetical order by canonical name. */
  definitions(): readonly T[] {
    return this.ordered;
  }

  /** Canonical command names in alphabetical order. */
  names(): string[] {
    return this.ordered.map((entry) => entry.name);
  }

  /** Registered alias names in alphabetical order. */
  aliasNames(): string[] {
    return Array.from(this.definitionsByAlias.keys()).sort();
  }

  /** Canonical names and aliases, sorted, for first-word Tab completion. */
  completionNames(): string[] {
    return Array.from(new Set([...this.names(), ...this.aliasNames()])).sort();
  }

  /** Definitions grouped by category in help order; empty groups are omitted. */
  groups(): CommandGroup<T>[] {
    const groups: CommandGroup<T>[] = [];
    for (const category of COMMAND_CATEGORY_ORDER) {
      const commands = this.ordered.filter(
        (entry) => entry.category === category,
      );
      if (commands.length > 0) {
        groups.push({ category, commands });
      }
    }
    return groups;
  }
}

/** Executable command registry: metadata plus handlers. */
export class CommandRegistry extends CommandCatalog<CommandDefinition> {}
