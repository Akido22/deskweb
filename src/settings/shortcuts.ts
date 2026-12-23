/** Static, human-readable list of keyboard shortcuts shown in Settings. */

export interface ShortcutEntry {
  keys: readonly string[];
  label: string;
  /** Translation key used by Settings; `label` stays the English fallback. */
  labelKey?: string;
  /** Optional warning, e.g. when the browser or OS may swallow the keys. */
  note?: string;
  /** Translation key for `note`. */
  noteKey?: string;
}

export const SHORTCUTS: readonly ShortcutEntry[] = [
  {
    keys: ["F1"],
    label: "Open or close the Start menu",
    labelKey: "shortcuts.start",
  },
  {
    keys: ["Meta"],
    label: "Open or close the Start menu",
    note: "The OS may intercept the Windows/Meta key.",
    labelKey: "shortcuts.start",
    noteKey: "shortcuts.start.note",
  },
  {
    keys: ["Alt+Q", "Shift+Alt+Q"],
    label: "Cycle through visible windows",
    labelKey: "shortcuts.cycle",
  },
  {
    keys: ["Alt+Tab", "Shift+Alt+Tab"],
    label: "Cycle through visible windows",
    note: "The OS or browser may intercept Alt+Tab.",
    labelKey: "shortcuts.cycle",
    noteKey: "shortcuts.cycle.note",
  },
  {
    keys: ["Alt+W", "Alt+F4"],
    label: "Close the focused window",
    note: "The OS may intercept Alt+F4.",
    labelKey: "shortcuts.closeWindow",
    noteKey: "shortcuts.closeWindow.note",
  },
  {
    keys: ["Escape"],
    label: "Close menus, dialogs and overlays",
    labelKey: "shortcuts.escape",
  },
  {
    keys: ["Ctrl+Alt+Left", "Ctrl+Alt+Right", "Ctrl+Alt+1–9"],
    label: "Switch virtual desktops",
    labelKey: "shortcuts.desktops",
  },
  {
    keys: ["Ctrl+N", "Ctrl+O", "Ctrl+S", "Ctrl+Shift+S"],
    label: "Notepad: New, Open, Save, Save As",
    labelKey: "shortcuts.notepadFile",
  },
  {
    keys: ["Ctrl+F", "Ctrl+H"],
    label: "Notepad: Find and Replace",
    labelKey: "shortcuts.notepadFind",
  },
  {
    keys: ["Ctrl+Z", "Ctrl+Y"],
    label: "Paint: Undo and Redo",
    labelKey: "shortcuts.paintHistory",
  },
  {
    keys: ["F2", "Delete"],
    label: "File Manager: Rename / delete the selected item",
    labelKey: "shortcuts.fmRename",
  },
  {
    keys: ["Ctrl+C", "Ctrl+X", "Ctrl+V"],
    label: "File Manager: Copy, Cut, Paste",
    labelKey: "shortcuts.fmClipboard",
  },
  {
    keys: ["Ctrl+Shift+C", "Ctrl+Shift+V"],
    label: "Terminal and shell window: Copy, Paste",
    labelKey: "shortcuts.terminalClipboard",
  },
  {
    keys: ["Tab"],
    label: "Terminal and DOS shell: complete commands and paths",
    labelKey: "shortcuts.terminalComplete",
  },
  {
    keys: ["Up", "Down"],
    label: "Terminal and DOS shell: browse command history",
    labelKey: "shortcuts.terminalHistory",
  },
];
