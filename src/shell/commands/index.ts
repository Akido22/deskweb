import type { CommandHandler } from "../shell";
import { about } from "./about";
import { aliasCommand } from "./alias";
import { cd } from "./cd";
import { cls } from "./cls";
import { clip } from "./clip";
import { copy } from "./copy";
import { dateCommand } from "./date";
import { del } from "./del";
import { dir } from "./dir";
import { echo } from "./echo";
import { exit } from "./exit";
import { exportfs } from "./exportfs";
import { findCommand } from "./find";
import { help } from "./help";
import { historyCommand } from "./history";
import { importfs } from "./importfs";
import { mkdir } from "./mkdir";
import { more } from "./more";
import { paste } from "./paste";
import { move } from "./move";
import { ren } from "./ren";
import { run } from "./run";
import { setCommand } from "./set";
import { timeCommand } from "./time";
import { tree } from "./tree";
import { typeCommand } from "./type";
import { unaliasCommand } from "./unalias";
import { ver } from "./ver";
import { win } from "./win";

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
};

/** Look up a command handler by lowercase command name. */
export function getCommand(name: string): CommandHandler | undefined {
  return commands[name];
}

/** All available command names in alphabetical order. */
export function getCommandNames(): string[] {
  return Object.keys(commands).sort();
}
