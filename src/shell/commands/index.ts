import type { CommandHandler } from "../shell";
import { about } from "./about";
import { cd } from "./cd";
import { cls } from "./cls";
import { copy } from "./copy";
import { del } from "./del";
import { dir } from "./dir";
import { echo } from "./echo";
import { exit } from "./exit";
import { exportfs } from "./exportfs";
import { help } from "./help";
import { importfs } from "./importfs";
import { mkdir } from "./mkdir";
import { move } from "./move";
import { run } from "./run";
import { typeCommand } from "./type";
import { ver } from "./ver";
import { win } from "./win";

export const commands: Readonly<Record<string, CommandHandler>> = {
  help,
  cls,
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
  run,
  win,
  exportfs,
  importfs,
};

/** Look up a command handler by lowercase command name. */
export function getCommand(name: string): CommandHandler | undefined {
  return commands[name];
}

/** All available command names in alphabetical order. */
export function getCommandNames(): string[] {
  return Object.keys(commands).sort();
}
