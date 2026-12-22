/** Static, human-readable list of keyboard shortcuts shown in Settings. */

export interface ShortcutEntry {
  keys: readonly string[];
  label: string;
  /** Optional warning, e.g. when the browser or OS may swallow the keys. */
  note?: string;
}

export const SHORTCUTS: readonly ShortcutEntry[] = [
  { keys: ["F1"], label: "Open or close the Start menu" },
  {
    keys: ["Meta"],
    label: "Open or close the Start menu",
    note: "The OS may intercept the Windows/Meta key.",
  },
  {
    keys: ["Alt+Q", "Shift+Alt+Q"],
    label: "Cycle through visible windows",
  },
  {
    keys: ["Alt+Tab", "Shift+Alt+Tab"],
    label: "Cycle through visible windows",
    note: "The OS or browser may intercept Alt+Tab.",
  },
  {
    keys: ["Alt+W", "Alt+F4"],
    label: "Close the focused window",
    note: "The OS may intercept Alt+F4.",
  },
  { keys: ["Escape"], label: "Close menus, dialogs and overlays" },
  {
    keys: ["Ctrl+N", "Ctrl+O", "Ctrl+S", "Ctrl+Shift+S"],
    label: "Notepad: New, Open, Save, Save As",
  },
  {
    keys: ["Ctrl+F", "Ctrl+H"],
    label: "Notepad: Find and Replace",
  },
  { keys: ["Ctrl+Z", "Ctrl+Y"], label: "Paint: Undo and Redo" },
  {
    keys: ["F2", "Delete"],
    label: "File Manager: Rename / delete the selected item",
  },
  {
    keys: ["Ctrl+C", "Ctrl+X", "Ctrl+V"],
    label: "File Manager: Copy, Cut, Paste",
  },
  {
    keys: ["Ctrl+Shift+C", "Ctrl+Shift+V"],
    label: "Terminal and shell window: Copy, Paste",
  },
  {
    keys: ["Tab"],
    label: "Terminal and DOS shell: complete commands and paths",
  },
  {
    keys: ["Up", "Down"],
    label: "Terminal and DOS shell: browse command history",
  },
];
