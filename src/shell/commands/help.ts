import type { CommandHandler } from "../shell";

const HELP_LINES = [
  "DeskWeb 0.12.0 «Beige» shell commands:",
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
  "  del <file>           Move a file to the Recycle Bin",
  "  copy <src> <dst>     Copy a file",
  "  move <src> <dst>     Move a file",
  "  clip [copy|cut <path>|clear] Shared file clipboard (also used by File Manager)",
  "  paste [directory]    Paste the shared file clipboard into a directory",
  "  ren <src> <dst>      Rename or move a file/folder",
  "  tree [path]          Show a recursive directory tree (limited)",
  "  more <file>          Print a file or pipe input (-- More -- every 20 lines)",
  "  find <pattern> [path] Search names recursively (case-insensitive substring)",
  "  date                 Show the current date",
  "  time                 Show the current time",
  "  set [NAME[=value]]   Show or set environment variables (%NAME%)",
  "  alias [NAME=command] Show or define command aliases",
  "  unalias <name>       Remove a command alias",
  "  history [pattern]    Show command history, optionally filtered",
  "  run <app> [args...]  Start an application (GUI mode)",
  "  win                  Switch to the GUI",
  "  exportfs [file]      Export the VFS as JSON",
  "  importfs <file>      Import a VFS JSON file",
  "",
  "Operators: ; (next), && (if previous succeeded), | (pipe), > (redirect)",
  "Variables and aliases are saved for future sessions; CD follows the current directory.",
];

export const help: CommandHandler = async (ctx) => {
  for (const line of HELP_LINES) {
    ctx.io.writeLine(line);
  }
  return 0;
};
