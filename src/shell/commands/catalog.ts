import type { CommandMetadata } from "./registry";

/**
 * Single source of command metadata. Handlers live in `commands` (index.ts);
 * the registry pairs each entry below with its handler at start-up.
 */
export const COMMAND_METADATA: readonly CommandMetadata[] = [
  // Shell and environment
  {
    name: "help",
    summary: "Show this help or details for a command",
    usage: "help [command]",
    category: "shell",
    completion: { args: "command" },
  },
  {
    name: "cls",
    summary: "Clear the screen",
    usage: "cls",
    category: "shell",
  },
  {
    name: "ver",
    summary: "Show the DeskWeb version",
    usage: "ver",
    category: "shell",
  },
  {
    name: "about",
    summary: "About DeskWeb and README.TXT",
    usage: "about",
    category: "shell",
  },
  {
    name: "exit",
    summary: "Close Terminal, or power off the fullscreen shell",
    usage: "exit",
    category: "shell",
  },
  {
    name: "date",
    summary: "Show the current date",
    usage: "date",
    category: "shell",
  },
  {
    name: "time",
    summary: "Show the current time",
    usage: "time",
    category: "shell",
  },
  {
    name: "set",
    summary: "Show or set environment variables (%NAME%)",
    usage: "set [NAME[=value]]",
    category: "shell",
  },
  {
    name: "alias",
    summary: "Show or define command aliases",
    usage: "alias [NAME=command]",
    category: "shell",
  },
  {
    name: "unalias",
    summary: "Remove a command alias",
    usage: "unalias <name>",
    category: "shell",
  },
  {
    name: "history",
    summary: "Show command history, optionally filtered",
    usage: "history [pattern]",
    category: "shell",
  },
  {
    name: "which",
    summary: "Show the command matched by a name or alias",
    usage: "which <command...>",
    category: "shell",
    completion: { args: "command" },
  },
  // Files and VFS
  {
    name: "dir",
    summary: "List directory contents",
    usage: "dir [path]",
    category: "files",
  },
  {
    name: "cd",
    summary: "Change or print the current directory",
    usage: "cd [path]",
    category: "files",
  },
  {
    name: "mkdir",
    summary: "Create a directory",
    usage: "mkdir <name>",
    category: "files",
  },
  {
    name: "type",
    summary: "Print a file",
    usage: "type <file>",
    category: "files",
  },
  {
    name: "echo",
    summary: "Print text (supports > redirect)",
    usage: "echo <text...>",
    category: "files",
  },
  {
    name: "del",
    summary: "Move a file to the Recycle Bin",
    usage: "del <file>",
    category: "files",
  },
  {
    name: "copy",
    summary: "Copy a file or directory",
    usage: "copy <src> <dst>",
    category: "files",
  },
  {
    name: "move",
    summary: "Move a file or directory",
    usage: "move <src> <dst>",
    category: "files",
  },
  {
    name: "ren",
    summary: "Rename or move a file/folder",
    usage: "ren <src> <dst>",
    category: "files",
  },
  {
    name: "tree",
    summary: "Show a recursive directory tree (limited)",
    usage: "tree [path]",
    category: "files",
  },
  {
    name: "more",
    summary: "Print a file or pipe input (-- More -- every 20 lines)",
    usage: "more <file>",
    category: "files",
  },
  {
    name: "find",
    summary: "Search names recursively (case-insensitive substring)",
    usage: "find <pattern> [path]",
    category: "files",
  },
  {
    name: "clip",
    summary: "Shared file clipboard (also used by File Manager)",
    usage: "clip [copy <path>|cut <path>|clear]",
    category: "files",
  },
  {
    name: "paste",
    summary: "Paste the shared file clipboard into a directory",
    usage: "paste [directory]",
    category: "files",
    completion: { args: "directory" },
  },
  {
    name: "exportfs",
    summary: "Export the VFS as JSON",
    usage: "exportfs [file]",
    category: "files",
  },
  {
    name: "importfs",
    summary: "Import a VFS JSON file",
    usage: "importfs <file>",
    category: "files",
  },
  // Applications and windows
  {
    name: "run",
    summary: "Start an application (GUI mode)",
    usage: "run <app> [args...]",
    category: "apps",
  },
  {
    name: "win",
    summary: "Switch to the GUI",
    usage: "win",
    category: "apps",
  },
];
