import type { CommandHandler } from "../shell";
import { about } from "./about";
import { aliasCommand } from "./alias";
import { call } from "./call";
import { COMMAND_METADATA } from "./catalog";
import { cd } from "./cd";
import { cls } from "./cls";
import { clip } from "./clip";
import { copy } from "./copy";
import { dateCommand } from "./date";
import { del } from "./del";
import { df } from "./df";
import { dir } from "./dir";
import { echo } from "./echo";
import { exit } from "./exit";
import { exportfs } from "./exportfs";
import { fc } from "./fc";
import { findCommand } from "./find";
import { grep } from "./grep";
import { head } from "./head";
import { help } from "./help";
import { historyCommand } from "./history";
import { importfs } from "./importfs";
import { mkdir } from "./mkdir";
import { mem } from "./mem";
import { more } from "./more";
import { paste } from "./paste";
import { ping } from "./ping";
import { move } from "./move";
import { CommandRegistry, type CommandDefinition } from "./registry";
import { ren } from "./ren";
import { reboot } from "./reboot";
import { run } from "./run";
import { setCommand } from "./set";
import { shutdown } from "./shutdown";
import { sleep } from "./sleep";
import { sort } from "./sort";
import { start } from "./start";
import { systeminfo } from "./systeminfo";
import { tail } from "./tail";
import { taskkill } from "./taskkill";
import { tasklist } from "./tasklist";
import { timeCommand } from "./time";
import { tree } from "./tree";
import { typeCommand } from "./type";
import { unaliasCommand } from "./unalias";
import { unzip } from "./unzip";
import { ver } from "./ver";
import { wc } from "./wc";
import { which } from "./which";
import { win } from "./win";
import { zip } from "./zip";

/** Legacy handler map kept for compatibility with existing imports. */
export const commands: Readonly<Record<string, CommandHandler>> = {
  help,
  cls,
  clip,
  ver,
  about,
  exit,
  dir,
  cd,
  mkdir,
  type: typeCommand,
  echo,
  del,
  copy,
  move,
  ren,
  run,
  win,
  exportfs,
  importfs,
  tree,
  more,
  paste,
  find: findCommand,
  date: dateCommand,
  time: timeCommand,
  set: setCommand,
  alias: aliasCommand,
  unalias: unaliasCommand,
  history: historyCommand,
  which,
  head,
  tail,
  wc,
  grep,
  sort,
  fc,
  zip,
  unzip,
  start,
  tasklist,
  taskkill,
  df,
  mem,
  systeminfo,
  shutdown,
  reboot,
  call,
  sleep,
  ping,
};

function createRegistry(): CommandRegistry {
  const missingMetadata = new Set(Object.keys(commands));
  const definitions: CommandDefinition[] = [];
  for (const metadata of COMMAND_METADATA) {
    const handler = commands[metadata.name];
    if (handler === undefined) {
      throw new Error(`No handler registered for command: ${metadata.name}`);
    }
    missingMetadata.delete(metadata.name);
    definitions.push({ ...metadata, handler });
  }
  if (missingMetadata.size > 0) {
    throw new Error(
      `Command metadata missing for: ${Array.from(missingMetadata).sort().join(", ")}`,
    );
  }
  return new CommandRegistry(definitions);
}

/** Metadata, aliases and handlers for every built-in command. */
export const commandRegistry: CommandRegistry = createRegistry();
/** Registry the shell uses when no custom one is supplied. */
export const defaultCommandRegistry = commandRegistry;

/** Look up a command handler by name or alias. */
export function getCommand(name: string): CommandHandler | undefined {
  return commandRegistry.get(name)?.handler;
}

/** Metadata for a command or alias. */
export function getCommandDefinition(
  name: string,
): CommandDefinition | undefined {
  return commandRegistry.get(name);
}

/** All available canonical command names in alphabetical order. */
export function getCommandNames(): string[] {
  return commandRegistry.names();
}

export type {
  CommandCategory,
  CommandCompletion,
  CommandDefinition,
  CommandMetadata,
  CommandPermission,
  CompletionKind,
} from "./registry";
export { COMMAND_CATEGORY_TITLES } from "./registry";
