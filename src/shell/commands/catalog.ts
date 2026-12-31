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
  {
    name: "fc",
    summary: "Compare two text files line by line",
    usage: "fc <file1> <file2>",
    category: "files",
  },
  {
    name: "zip",
    summary: "Create a ZIP archive from files or folders",
    usage: "zip <archive.zip> <source...>",
    category: "files",
  },
  {
    name: "unzip",
    summary: "Extract a ZIP archive into a directory",
    usage: "unzip <archive.zip> [directory]",
    category: "files",
  },
  // Text and data
  {
    name: "head",
    summary: "Print the first lines of a file or pipe input (default 10)",
    usage: "head [-n lines] [file]",
    category: "text",
    completion: { args: "path", options: ["-n"] },
  },
  {
    name: "tail",
    summary: "Print the last lines of a file or pipe input (default 10)",
    usage: "tail [-n lines] [file]",
    category: "text",
    completion: { args: "path", options: ["-n"] },
  },
  {
    name: "wc",
    summary: "Count lines, words and bytes in a file or pipe input",
    usage: "wc [file]",
    category: "text",
  },
  {
    name: "grep",
    summary: "Print lines that contain a literal pattern (options: -i, -n)",
    usage: "grep [-i] [-n] <pattern> [file]",
    category: "text",
    completion: { args: "path", options: ["-i", "-n"] },
  },
  {
    name: "sort",
    summary: "Sort lines alphabetically (option: -r for reverse)",
    usage: "sort [-r] [file]",
    category: "text",
    completion: { args: "path", options: ["-r"] },
  },
  // System
  {
    name: "start",
    aliases: ["open"],
    summary: "Open an app or file, or run a background command with /b",
    usage: "start <app|file> [arguments...] | start /b <command...>",
    category: "system",
    completion: { args: "path", options: ["/b"] },
  },
  {
    name: "tasklist",
    aliases: ["ps"],
    summary: "List open windows and background tasks",
    usage: "tasklist",
    category: "system",
  },
  {
    name: "taskkill",
    summary: "Close windows by id or app id, or stop background tasks",
    usage: "taskkill <id|app>...",
    category: "system",
  },
  {
    name: "df",
    summary: "Show VFS storage usage",
    usage: "df",
    category: "system",
  },
  {
    name: "mem",
    summary: "Show JavaScript heap usage when the browser exposes it",
    usage: "mem",
    category: "system",
  },
  {
    name: "systeminfo",
    summary: "Show DeskWeb and browser system information",
    usage: "systeminfo",
    category: "system",
  },
  {
    name: "shutdown",
    summary: "Power off DeskWeb",
    usage: "shutdown",
    category: "system",
  },
  {
    name: "reboot",
    summary: "Restart DeskWeb and reload the page",
    usage: "reboot",
    category: "system",
  },
  // Scripts and background tasks
  {
    name: "call",
    aliases: ["batch"],
    summary: "Run a batch script (.bat/.cmd)",
    usage: "call <file.bat> [arguments...]",
    category: "scripts",
  },
  {
    name: "sleep",
    summary: "Wait for the given number of seconds (stoppable with taskkill)",
    usage: "sleep <seconds>",
    category: "scripts",
  },
  // Network
  {
    name: "ping",
    summary: "Measure HTTP round-trip time (HTTP ping, not ICMP)",
    usage: "ping [-c count] [-w timeout_ms] <host|url>",
    category: "network",
    permissions: ["network"],
    completion: { args: "none", options: ["-c", "-w"] },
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
