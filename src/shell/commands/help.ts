import type { CommandHandler } from "../shell";

const HELP_LINES = [
  "DeskWeb 0.8.0 «Beige» shell commands:",
  "  help                 Show this help",
  "  cls                  Clear the screen",
  "  ver                  Show the DeskWeb version",
  "  about                About DeskWeb and README.TXT",
  "  exit                 Close Terminal, or power off the fullscreen shell",
  "  dir [path]           List directory contents",
  "  cd [path]            Change or print the current directory",
  "  mkdir <path>         Create a directory",
  "  type <file>          Print a file",
  "  echo <text...>       Print text (supports > redirect)",
  "  del <file>           Delete a file",
  "  copy <src> <dst>     Copy a file",
  "  move <src> <dst>     Move a file",
  "  run <app> [args...]  Start an application (GUI mode)",
  "  win                  Switch to the GUI",
  "  exportfs [file]      Export the VFS as JSON",
  "  importfs <file>      Import a VFS JSON file",
];

export const help: CommandHandler = async (ctx) => {
  for (const line of HELP_LINES) {
    ctx.io.writeLine(line);
  }
  return 0;
};
