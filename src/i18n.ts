/**
 * Interface translations for DeskWeb.
 *
 * The default language is English so that the stock interface (and every
 * selector/text used by the existing tests) stays unchanged. Russian is the
 * second supported language. Unknown keys fall back to English and finally to
 * the key itself, so a missing translation can never leave the UI blank.
 *
 * The chosen language lives in the persisted settings and therefore in
 * localStorage. It is read on every call: a live language switch asks the
 * window manager and each app to re-label themselves, so there is no need for
 * a cache that could become stale.
 */
import { loadSettings, updateSettings, type Language } from "./settings/store";

export type { Language };

export const DEFAULT_LANGUAGE: Language = "en";
export const SUPPORTED_LANGUAGES: readonly Language[] = ["en", "ru"];

/** Values interpolated into `{name}` placeholders. */
export type TranslationParams = Readonly<Record<string, string | number>>;

/** English source strings. These are also the fallback for every language. */
export const ENGLISH_TRANSLATIONS: Readonly<Record<string, string>> = {
  // --- application titles ------------------------------------------------
  "app.about.title": "About",
  "app.terminal.title": "Terminal",
  "app.notepad.title": "Notepad",
  "app.calc.title": "Calculator",
  "app.fm.title": "File Manager",
  "app.paint.title": "Paint",
  "app.settings.title": "Settings",
  "app.taskmgr.title": "Task Manager",
  "app.clock.title": "Clock",
  "app.recycle.title": "Recycle Bin",

  // --- shared ------------------------------------------------------------
  "common.ready": "Ready.",
  "common.cancel": "Cancel",
  "common.ok": "OK",
  "common.refresh": "Refresh",
  "common.restore": "Restore",
  "common.file": "File",
  "common.folder": "Folder",

  // --- errors ------------------------------------------------------------
  "vfs.error.notFound": "File not found: {path}",
  "vfs.error.alreadyExists": "File already exists: {path}",
  "vfs.error.notADirectory": "Not a directory: {path}",
  "vfs.error.isADirectory": "Is a directory: {path}",
  "vfs.error.notEmpty": "Directory not empty: {path}",
  "vfs.error.invalidName": "Invalid name: {path}",
  "vfs.error.invalidPath": "Invalid path: {path}",
  "vfs.error.pathEscape": "Cannot go above root",
  "vfs.error.io": "I/O error: {path}",
  "vfs.error.readOnly": "Read-only: {path}",

  // --- desktop -----------------------------------------------------------
  "desktop.icons.aria": "Desktop icons",
  "desktop.open": "Open {name}",

  // --- start menu --------------------------------------------------------
  "start.aria": "Start menu",
  "start.about": "About",
  "start.shutdown": "Shutdown",
  "start.mode": "Window mode: {mode}",
  "start.hint": "F1 Start · Alt+Q Switch · Alt+W Close",
  "start.hint.title":
    "Alt+Tab / Shift+Alt+Tab switch windows; Alt+F4 closes; Meta opens Start. Browser-safe: Alt+Q / Shift+Alt+Q, Alt+W, F1. Escape closes menus.",
  "start.search.aria": "Search apps and actions",
  "start.search.placeholder": "Search apps and actions",
  "start.noMatches": "No matches",
  "start.pin": "Pin to taskbar",
  "start.unpin": "Unpin from taskbar",

  // --- taskbar -----------------------------------------------------------
  "taskbar.start": "Start",
  "taskbar.start.title": "Start menu (F1)",
  "taskbar.start.aria": "Start menu",
  "taskbar.windows.aria": "Open windows",
  "taskbar.clock": "Clock",
  "taskbar.minimizeAll": "Minimize all windows",
  "taskbar.restoreAll": "Restore all windows",
  "taskbar.pinned.aria": "Pinned apps",
  "taskbar.pinned.open": "Open {name}",

  // --- window manager ----------------------------------------------------
  "wm.mode.floating": "Floating",
  "wm.mode.tiled": "Tiled",
  "wm.mode.label": "Window mode: {mode}",
  "wm.menu.restore": "Restore",
  "wm.menu.minimize": "Minimize",
  "wm.menu.maximize": "Maximize",
  "wm.menu.close": "Close",
  "wm.menu.minimizeAll": "Minimize all windows",
  "wm.menu.restoreAll": "Restore all windows",
  "wm.menu.shutdown": "Shut down",
  "wm.toast.minimized": "All windows minimized",
  "wm.toast.restored": "All windows restored",
  "wm.toast.snapTop": "Window snapped: top",
  "wm.toast.snapLeft": "Window snapped: left",
  "wm.toast.snapRight": "Window snapped: right",
  "wm.switcher.title": "Switch window",
  "wm.resize": "Resize",

  // --- shell host / power off -------------------------------------------
  "main.shellHint": "Type 'exit' to power off DeskWeb.",
  "main.powerOffText":
    "DeskWeb 0.10.0 «Beige»\n\nSystem halted.\nIt is now safe to close this tab.",
  "main.powerOn": "Power on",

  // --- boot failure / shell input ---------------------------------------
  "boot.pressF5": "Press F5 to retry.",
  "boot.retry": "Retry",
  "shell.inputAria": "Shell input",

  // --- PWA banners -------------------------------------------------------
  "pwa.updateAvailable":
    "A new version of DeskWeb is available. Reload to update.",
  "pwa.reload": "Reload",
  "pwa.reloading": "Reloading...",
  "pwa.later": "Later",
  "pwa.offlineReady": "DeskWeb is ready to work offline.",
  "pwa.dismiss": "Dismiss",
  "pwa.dismissOffline": "Dismiss offline notification",

  // --- About -------------------------------------------------------------
  "about.description":
    "A retro browser OS with a DOS shell and a Windows 1/2/3-style window manager.",
  "about.stack":
    "Built with TypeScript, Vite, IndexedDB and Canvas. No UI frameworks.",

  // --- Terminal opening text --------------------------------------------
  "terminal.banner": "DeskWeb 0.10.0 «Beige» — Terminal",
  "terminal.hint": "Type 'help' for commands.",

  // --- Calculator --------------------------------------------------------
  "calc.error": "Error",

  // --- Clock / calendar --------------------------------------------------
  "clock.previousMonth": "Previous month",
  "clock.nextMonth": "Next month",
  "clock.today": "Today",

  // --- Task Manager ------------------------------------------------------
  "taskmgr.refresh": "Refresh",
  "taskmgr.endTask": "End Task",
  "taskmgr.column.window": "Window",
  "taskmgr.column.task": "Task",
  "taskmgr.column.appId": "App ID",
  "taskmgr.column.state": "State",
  "taskmgr.empty": "No open tasks.",
  "taskmgr.registeredApps": "Registered applications",
  "taskmgr.state.focused": "Focused",
  "taskmgr.state.minimized": "Minimized",
  "taskmgr.state.maximized": "Maximized",
  "taskmgr.state.normal": "Normal",
  "taskmgr.selected": "Selected: {title} ({id})",
  "taskmgr.summary": "{windows} · {apps} registered applications",
  "taskmgr.summary.windows": "{count} open window",
  "taskmgr.summary.windowsPlural": "{count} open windows",
  "taskmgr.systemUnavailable": "System window API is unavailable.",
  "taskmgr.selectTask": "Select a task to end.",
  "taskmgr.refreshed": "Task list refreshed.",
  "taskmgr.ended": "Ended task {title} ({id}).",
  "taskmgr.endedUntitled": "Ended task {id}.",

  // --- Recycle Bin -------------------------------------------------------
  "recycle.restore": "Restore",
  "recycle.restoreAll": "Restore All",
  "recycle.empty": "Empty Recycle Bin",
  "recycle.emptyConfirm": "Empty",
  "recycle.folder": "Folder",
  "recycle.file": "File",
  "recycle.column.name": "Name",
  "recycle.column.original": "Original location",
  "recycle.column.deleted": "Deleted",
  "recycle.column.type": "Type",
  "recycle.emptyMessage": "Recycle Bin is empty.",
  "recycle.selected": "Selected: {name}",
  "recycle.selectToRestore": "Select an item to restore.",
  "recycle.restoreFailed": "Restore failed: {error}",
  "recycle.restored": "Restored {name} to {path}.",
  "recycle.refreshed": "Recycle Bin refreshed.",
  "recycle.alreadyEmpty": "Recycle Bin is already empty.",
  "recycle.confirmEmpty":
    "Permanently delete all {count} {items} in the Recycle Bin? This cannot be undone.",
  "recycle.item": "item",
  "recycle.items": "items",
  "recycle.cancelled": "Empty Recycle Bin cancelled.",
  "recycle.emptyFailed": "Empty Recycle Bin failed: {error}",
  "recycle.emptied": "Recycle Bin emptied.",
  "recycle.restoredOne": "Restored 1 item.",
  "recycle.restoredManyItems": "Restored {count} items.",
  "recycle.restoredMany": "Restored {restored}; failed {failed}: {error}",

  // --- File Manager ------------------------------------------------------
  "fm.up": "Up",
  "fm.refresh": "Refresh",
  "fm.currentPath": "Current path",
  "fm.breadcrumbs": "Path breadcrumbs",
  "fm.newItemPlaceholder": "New file or folder",
  "fm.newItemAria": "New file or folder name",
  "fm.newFile": "New File",
  "fm.newFolder": "New Folder",
  "fm.rename": "Rename",
  "fm.copy": "Copy",
  "fm.cut": "Cut",
  "fm.paste": "Paste",
  "fm.delete": "Delete",
  "fm.folders": "Folders",
  "fm.ready": "Ready",
  "fm.ok": "OK",
  "fm.directory": "Directory",
  "fm.loadingImage": "Loading image...",
  "fm.invalidImage": "Invalid image",
  "fm.menu.open": "Open",
  "fm.menu.openWith": "Open With...",
  "fm.openWith": "Open With",
  "fm.openWith.message": "Open {name} with:",
  "fm.openWith.remember": "Remember for .{ext}",
  "fm.import": "Import",
  "fm.status.sameFolder": "Item is already in this folder",
  "fm.status.moved": "Moved {name} to {path}",
  "fm.status.moveCancelled": "Move cancelled",
  "fm.status.itemCount": "{count} item(s) in {path}",
  "fm.status.notDirectory": "Not a directory: {path}",
  "fm.status.enterFileName": "Enter a file name",
  "fm.status.fileExists": "File already exists: {path}",
  "fm.status.created": "Created {path}",
  "fm.status.enterFolderName": "Enter a folder name",
  "fm.status.selectToCopy": "Select an item to copy",
  "fm.status.copied": "Copied {name}",
  "fm.status.selectToCut": "Select an item to cut",
  "fm.status.cut": "Cut {name}",
  "fm.status.clipboardEmpty": "Clipboard is empty",
  "fm.status.copiedTo": "Copied {name} to {path}",
  "fm.status.renameCancelled": "Rename cancelled",
  "fm.status.deleteCancelled": "Delete cancelled",
  "fm.status.selectToRename": "Select an item to rename",
  "fm.rename.message": "New name for {name}:",
  "fm.rename.aria": "New name",
  "fm.status.selectToDelete": "Select an item to delete",
  "fm.delete.confirmFolder": "Delete folder {name} and its contents?",
  "fm.delete.confirmFile": "Delete {name}?",
  "fm.status.enterNewName": "Enter a new name",
  "fm.status.renamed": "Renamed {oldName} to {newName}",
  "fm.status.deleted": "Deleted {path} (moved to Recycle Bin)",
  "fm.status.nameUnchanged": "Name unchanged",
  "fm.status.nameEmpty": "Name cannot be empty",
  "fm.status.openedWith": "Opening {name} with {app}",
  "fm.status.imported": "Imported {count} file(s)",
  "fm.status.importedSkipped": "Imported {count} file(s), skipped {skipped}",

  // --- Notepad -----------------------------------------------------------
  "notepad.fileLabel": "File:",
  "notepad.filePathAria": "File path",
  "notepad.new": "New",
  "notepad.open": "Open",
  "notepad.save": "Save",
  "notepad.saveAs": "Save As",
  "notepad.find": "Find",
  "notepad.replace": "Replace",
  "notepad.wrapAria": "Word wrap",
  "notepad.wrap": "Wrap",
  "notepad.recent": "Recent:",
  "notepad.recentAria": "Recent files",
  "notepad.findPlaceholder": "Find",
  "notepad.findAria": "Find text",
  "notepad.prev": "Prev",
  "notepad.next": "Next",
  "notepad.replaceWithPlaceholder": "Replace with",
  "notepad.replaceWithAria": "Replace with",
  "notepad.replaceAll": "Replace All",
  "notepad.close": "Close",
  "notepad.documentAria": "Document",
  "notepad.ready": "Ready",
  "notepad.modified": "Modified",
  "notepad.recentPlaceholder": "Recent files...",
  "notepad.opened": "Opened {path}",
  "notepad.saved": "Saved {path}",
  "notepad.newDocument": "New document",
  "notepad.unsavedTitle": "Unsaved changes",
  "notepad.discardMessage": "Discard unsaved changes?",
  "notepad.discard": "Discard",
  "notepad.saveAsMessage": "Save the document to:",
  "notepad.pathEmpty": "Path cannot be empty",
  "notepad.searchEmpty": "Search text is empty",
  "notepad.notFound": "Not found: {query}",
  "notepad.found": "Found: {query}",
  "notepad.noChange": "No change",
  "notepad.replacedOne": "Replaced 1 occurrence",
  "notepad.replacedMany": "Replaced {count} occurrences",
  "notepad.wrapOn": "Word wrap on",
  "notepad.wrapOff": "Word wrap off",
  "notepad.openPrompt": "Open: enter a path and press Enter",

  // --- Paint -------------------------------------------------------------
  "paint.tool.pencil": "Pencil",
  "paint.tool.line": "Line",
  "paint.tool.rectangle": "Rectangle",
  "paint.tool.ellipse": "Ellipse",
  "paint.tool.fill": "Fill",
  "paint.tool.eraser": "Eraser",
  "paint.fileLabel": "File:",
  "paint.imagePathAria": "Image path",
  "paint.save": "Save",
  "paint.saveAs": "Save As",
  "paint.open": "Open",
  "paint.download": "Download",
  "paint.clear": "Clear",
  "paint.history": "History:",
  "paint.undo": "Undo",
  "paint.undoTitle": "Undo (Ctrl+Z)",
  "paint.redo": "Redo",
  "paint.redoTitle": "Redo (Ctrl+Y)",
  "paint.tools": "Tools:",
  "paint.colors": "Colors:",
  "paint.custom": "Custom:",
  "paint.customColorAria": "Custom color",
  "paint.current": "Current:",
  "paint.zoom": "Zoom:",
  "paint.zoomAria": "Zoom level",
  "paint.grid": "Grid",
  "paint.gridTitle": "Toggle pixel grid overlay",
  "paint.canvasAria": "Paint canvas",
  "paint.ready": "Ready",
  "paint.saveAsPathAria": "Save as path",
  "paint.status.undo": "Undo",
  "paint.status.redo": "Redo",
  "paint.status.filled": "Filled",
  "paint.colorAria": "Color {color}",
  "paint.status.color": "Color {color}",
  "paint.status.tool": "Tool: {tool}",
  "paint.status.zoom": "Zoom {percent}%",
  "paint.gridOn": "Grid on",
  "paint.gridOff": "Grid off",
  "paint.encodeFailed": "Could not encode the canvas as PNG",
  "paint.saved": "Saved {path}",
  "paint.opened": "Opened {path}",
  "paint.downloaded": "Downloaded {fileName}",
  "paint.cleared": "Cleared",
  "paint.saveAsTitle": "Save As",
  "paint.saveAsMessage":
    "Enter the PNG path. The current image stays in the canvas.",
  "paint.overwriteTitle": "Overwrite file?",
  "paint.overwriteMessage": "{path} already exists. Overwrite it?",
  "paint.overwrite": "Overwrite",
  "paint.invalidImage": "Invalid image: {path} is not a PNG data URL",
  "paint.couldNotOpen": "Could not open the image",
  "paint.canvasUnavailable": "Canvas is not available",
  "paint.couldNotDecode": "Could not decode the PNG image",
  "paint.couldNotDraw": "Could not draw the PNG image",

  // --- calendar / time ---------------------------------------------------
  "calendar.month.0": "January",
  "calendar.month.1": "February",
  "calendar.month.2": "March",
  "calendar.month.3": "April",
  "calendar.month.4": "May",
  "calendar.month.5": "June",
  "calendar.month.6": "July",
  "calendar.month.7": "August",
  "calendar.month.8": "September",
  "calendar.month.9": "October",
  "calendar.month.10": "November",
  "calendar.month.11": "December",
  "calendar.day.0": "Sunday",
  "calendar.day.1": "Monday",
  "calendar.day.2": "Tuesday",
  "calendar.day.3": "Wednesday",
  "calendar.day.4": "Thursday",
  "calendar.day.5": "Friday",
  "calendar.day.6": "Saturday",
  "calendar.weekday.0": "Su",
  "calendar.weekday.1": "Mo",
  "calendar.weekday.2": "Tu",
  "calendar.weekday.3": "We",
  "calendar.weekday.4": "Th",
  "calendar.weekday.5": "Fr",
  "calendar.weekday.6": "Sa",
  "calendar.monthLabel": "{month} {year}",
  "time.date": "{day}, {month} {date}, {year}",
  "time.dateTime": "{day}, {month} {date}, {year} · {time}",

  // --- Settings ----------------------------------------------------------
  "settings.title": "Settings",
  "settings.subtitle":
    "Changes apply immediately and are stored in this browser (localStorage).",
  "settings.section.appearance": "Appearance",
  "settings.section.system": "System",
  "settings.section.data": "Data",
  "settings.section.shortcuts": "Shortcuts",
  "settings.theme": "Theme",
  "settings.wallpaper": "Wallpaper",
  "settings.custom": "Custom",
  "settings.customWallpaper.aria": "Custom wallpaper color",
  "settings.customAccent.aria": "Custom accent color",
  "settings.accentColor": "Accent color",
  "settings.accentHelp":
    "The accent colors active titlebars, selections, menus and focus outlines. Wallpaper uses flat colors only.",
  "settings.status.theme": "Theme: {theme}.",
  "settings.status.wallpaper": "Wallpaper: {label}.",
  "settings.status.wallpaperSaved": "Wallpaper colour saved.",
  "settings.status.accent": "Accent: {label}.",
  "settings.status.accentSaved": "Accent colour saved.",
  "settings.startMode": "Start mode",
  "settings.startMode.aria": "Start mode",
  "settings.startMode.dos": "DOS shell (default)",
  "settings.startMode.gui": "GUI desktop",
  "settings.status.startMode": "Start mode: {mode}. Used on the next start.",
  "settings.currentDateTime": "Current date and time",
  "settings.currentDateTime.aria": "Current date and time",
  "settings.clock24": "Use a 24-hour clock in the taskbar",
  "settings.status.clock24": "Taskbar clock: 24-hour format.",
  "settings.status.clock12": "Taskbar clock: 12-hour format.",
  "settings.installApp": "Install app",
  "settings.install": "Install DeskWeb",
  "settings.installed": "Installed",
  "settings.installHelp":
    "Install DeskWeb as a standalone app. You can launch it from your Start menu or home screen.",
  "settings.installHelpInstalled":
    "DeskWeb is installed and running as an app.",
  "settings.installHelpUnavailable":
    "Installation is not available in this browser. Use the browser menu to install DeskWeb or add it to your home screen.",
  "settings.installRequested": "Install prompt requested.",
  "settings.installAccepted":
    "Installation accepted. DeskWeb may now open as an app.",
  "settings.installDismissed":
    "Installation dismissed. You can try again from this page.",
  "settings.installDismissedNext":
    "Installation dismissed. You can try again on your next visit.",
  "settings.installUnavailable":
    "Installation is not available in this browser.",
  "settings.systemHelp":
    "The date and time come from this computer. The start mode is saved and used automatically on the next start: GUI opens the desktop after boot, DOS shows the shell as usual.",
  "settings.language": "Language",
  "language.en": "English",
  "language.ru": "Русский",
  "settings.language.aria": "Interface language",
  "settings.language.help":
    "The interface language changes immediately. Your choice is saved in this browser.",
  "settings.language.status": "Language: {language}.",
  "settings.data": "Data",
  "settings.resetVfs": "Reset VFS...",
  "settings.resetVfs.confirm":
    "Delete all files and restore the factory seed (C:\\DESKWEB and AUTOEXEC.BAT)? Shell history and settings are kept. The desktop reloads after the reset.",
  "settings.resetVfs.yes": "Reset VFS",
  "settings.resetVfs.restoring": "Restoring the factory filesystem...",
  "settings.resetVfs.failed": "VFS reset failed: {error}",
  "settings.resetVfs.restored":
    "Filesystem restored to the factory seed. Reloading...",
  "settings.filesystem": "Filesystem",
  "settings.resetVfs.help":
    "VFS reset restores the original seed files. It does not clear shell history, notepad recent files or appearance settings.",
  "settings.backup.download": "Download VFS backup",
  "settings.backup.restore": "Restore VFS from backup...",
  "settings.backup.confirm":
    "Restore the filesystem from a backup file? All current files and folders will be replaced.",
  "settings.backup.confirmYes": "Restore VFS",
  "settings.backup.preparing": "Preparing VFS backup...",
  "settings.backup.downloaded": "VFS backup downloaded as {filename}.",
  "settings.backup.failed": "VFS backup failed: {error}",
  "settings.backup.choose":
    "Restore VFS from {filename}? All current files and folders will be replaced by the backup. The desktop reloads afterwards.",
  "settings.backup.loaded":
    "Backup file {filename} loaded. Confirm the restore.",
  "settings.backup.readFailed": "Could not read backup file: {error}",
  "settings.backup.cancelled": "VFS restore cancelled.",
  "settings.backup.none": "No backup file selected.",
  "settings.backup.restoring": "Restoring VFS from backup...",
  "settings.backup.restoreFailed": "VFS restore failed: {error}",
  "settings.backup.restored": "Filesystem restored from backup. Reloading...",
  "settings.backup.label": "VFS backup",
  "settings.backup.help":
    "Download saves the current files as {filename}. Restore replaces all current files and folders with the chosen backup; the desktop reloads afterwards. Both actions are local and never use the network.",
  "settings.layout.reset": "Reset window layout...",
  "settings.layout.confirm":
    "Forget saved window positions and window mode, then reload the desktop? Files, shell history and appearance are kept.",
  "settings.layout.yes": "Reset layout",
  "settings.layout.cleared": "Window layout cleared. Reloading...",
  "settings.layout.label": "Window layout",
  "settings.layout.help":
    "Window layout reset forgets open windows, their positions and the floating/tiled mode. It does not affect files or settings.",
  "settings.shortcutsHelp":
    "Some system shortcuts (Alt+Tab, Alt+F4, the Meta key) can be captured by the operating system or browser before DeskWeb sees them. The browser-safe duplicates work everywhere.",
  "shortcuts.start": "Open or close the Start menu",
  "shortcuts.start.note": "The OS may intercept the Windows/Meta key.",
  "shortcuts.cycle": "Cycle through visible windows",
  "shortcuts.cycle.note": "The OS or browser may intercept Alt+Tab.",
  "shortcuts.closeWindow": "Close the focused window",
  "shortcuts.closeWindow.note": "The OS may intercept Alt+F4.",
  "shortcuts.escape": "Close menus, dialogs and overlays",
  "shortcuts.notepadFile": "Notepad: New, Open, Save, Save As",
  "shortcuts.notepadFind": "Notepad: Find and Replace",
  "shortcuts.paintHistory": "Paint: Undo and Redo",
  "shortcuts.fmRename": "File Manager: Rename / delete the selected item",
  "shortcuts.fmClipboard": "File Manager: Copy, Cut, Paste",
  "shortcuts.terminalClipboard": "Terminal and shell window: Copy, Paste",
  "shortcuts.terminalComplete":
    "Terminal and DOS shell: complete commands and paths",
  "shortcuts.terminalHistory": "Terminal and DOS shell: browse command history",
  "settings.confirm.cancel": "Cancel",
  "settings.theme.beige": "Beige",
  "settings.theme.classic": "Classic Gray",
  "settings.wallpaper.theme": "Theme",
  "settings.wallpaper.beige": "Beige",
  "settings.wallpaper.gray": "Gray",
  "settings.wallpaper.teal": "Teal",
  "settings.wallpaper.navy": "Navy",
  "settings.wallpaper.black": "Black",
  "settings.accent.blue": "Blue",
  "settings.accent.teal": "Teal",
  "settings.accent.green": "Green",
  "settings.accent.red": "Red",
  "settings.accent.magenta": "Magenta",
};

/** Russian interface strings. Every English key must have a Russian value. */
export const RUSSIAN_TRANSLATIONS: Readonly<Record<string, string>> = {
  // --- application titles ------------------------------------------------
  "app.about.title": "О программе",
  "app.terminal.title": "Терминал",
  "app.notepad.title": "Блокнот",
  "app.calc.title": "Калькулятор",
  "app.fm.title": "Проводник",
  "app.paint.title": "Paint",
  "app.settings.title": "Настройки",
  "app.taskmgr.title": "Диспетчер задач",
  "app.clock.title": "Часы",
  "app.recycle.title": "Корзина",

  // --- shared ------------------------------------------------------------
  "common.ready": "Готово.",
  "common.cancel": "Отмена",
  "common.ok": "ОК",
  "common.refresh": "Обновить",
  "common.restore": "Восстановить",
  "common.file": "Файл",
  "common.folder": "Папка",

  // --- errors ------------------------------------------------------------
  "vfs.error.notFound": "Файл не найден: {path}",
  "vfs.error.alreadyExists": "Файл уже существует: {path}",
  "vfs.error.notADirectory": "Не каталог: {path}",
  "vfs.error.isADirectory": "Это каталог: {path}",
  "vfs.error.notEmpty": "Каталог не пуст: {path}",
  "vfs.error.invalidName": "Недопустимое имя: {path}",
  "vfs.error.invalidPath": "Недопустимый путь: {path}",
  "vfs.error.pathEscape": "Нельзя подняться выше корня",
  "vfs.error.io": "Ошибка ввода-вывода: {path}",
  "vfs.error.readOnly": "Только для чтения: {path}",

  // --- desktop -----------------------------------------------------------
  "desktop.icons.aria": "Значки рабочего стола",
  "desktop.open": "Открыть {name}",

  // --- start menu --------------------------------------------------------
  "start.aria": "Меню «Пуск»",
  "start.about": "О системе",
  "start.shutdown": "Завершение работы",
  "start.mode": "Режим окон: {mode}",
  "start.hint": "F1 Пуск · Alt+Q Переключить · Alt+W Закрыть",
  "start.hint.title":
    "Alt+Tab / Shift+Alt+Tab переключают окна; Alt+F4 закрывает; Meta открывает «Пуск». Безопасные в браузере: Alt+Q / Shift+Alt+Q, Alt+W, F1. Escape закрывает меню.",
  "start.search.aria": "Поиск приложений и действий",
  "start.search.placeholder": "Поиск приложений и действий",
  "start.noMatches": "Ничего не найдено",
  "start.pin": "Закрепить на панели задач",
  "start.unpin": "Открепить от панели задач",

  // --- taskbar -----------------------------------------------------------
  "taskbar.start": "Пуск",
  "taskbar.start.title": "Меню «Пуск» (F1)",
  "taskbar.start.aria": "Меню «Пуск»",
  "taskbar.windows.aria": "Открытые окна",
  "taskbar.clock": "Часы",
  "taskbar.minimizeAll": "Свернуть все окна",
  "taskbar.restoreAll": "Восстановить все окна",
  "taskbar.pinned.aria": "Закреплённые приложения",
  "taskbar.pinned.open": "Открыть: {name}",

  // --- window manager ----------------------------------------------------
  "wm.mode.floating": "Плавающие",
  "wm.mode.tiled": "Мозаика",
  "wm.mode.label": "Режим окон: {mode}",
  "wm.menu.restore": "Восстановить",
  "wm.menu.minimize": "Свернуть",
  "wm.menu.maximize": "Развернуть",
  "wm.menu.close": "Закрыть",
  "wm.menu.minimizeAll": "Свернуть все окна",
  "wm.menu.restoreAll": "Восстановить все окна",
  "wm.menu.shutdown": "Завершить работу",
  "wm.toast.minimized": "Все окна свёрнуты",
  "wm.toast.restored": "Все окна восстановлены",
  "wm.toast.snapTop": "Окно прикреплено: сверху",
  "wm.toast.snapLeft": "Окно прикреплено: слева",
  "wm.toast.snapRight": "Окно прикреплено: справа",
  "wm.switcher.title": "Переключение окон",
  "wm.resize": "Изменить размер",

  // --- shell host / power off -------------------------------------------
  "main.shellHint": "Введите 'exit', чтобы выключить DeskWeb.",
  "main.powerOffText":
    "DeskWeb 0.10.0 «Beige»\n\nСистема остановлена.\nТеперь вкладку можно закрыть.",
  "main.powerOn": "Включить",

  // --- boot failure / shell input ---------------------------------------
  "boot.pressF5": "Нажмите F5 для повторной попытки.",
  "boot.retry": "Повторить",
  "shell.inputAria": "Ввод команды",

  // --- PWA banners -------------------------------------------------------
  "pwa.updateAvailable":
    "Доступна новая версия DeskWeb. Перезагрузите страницу, чтобы обновить.",
  "pwa.reload": "Перезагрузить",
  "pwa.reloading": "Перезагрузка...",
  "pwa.later": "Позже",
  "pwa.offlineReady": "DeskWeb готов к работе без сети.",
  "pwa.dismiss": "Скрыть",
  "pwa.dismissOffline": "Скрыть уведомление об офлайн-режиме",

  // --- About -------------------------------------------------------------
  "about.description":
    "Ретро-операционная система для браузера с оболочкой DOS и оконным менеджером в стиле Windows 1/2/3.",
  "about.stack":
    "Создана на TypeScript, Vite, IndexedDB и Canvas. Без UI-фреймворков.",

  // --- Terminal opening text --------------------------------------------
  "terminal.banner": "DeskWeb 0.10.0 «Beige» — Терминал",
  "terminal.hint": "Введите 'help' для списка команд.",

  // --- Calculator --------------------------------------------------------
  "calc.error": "Ошибка",

  // --- Clock / calendar --------------------------------------------------
  "clock.previousMonth": "Предыдущий месяц",
  "clock.nextMonth": "Следующий месяц",
  "clock.today": "Сегодня",

  // --- Task Manager ------------------------------------------------------
  "taskmgr.refresh": "Обновить",
  "taskmgr.endTask": "Снять задачу",
  "taskmgr.column.window": "Окно",
  "taskmgr.column.task": "Задача",
  "taskmgr.column.appId": "ID приложения",
  "taskmgr.column.state": "Состояние",
  "taskmgr.empty": "Нет открытых задач.",
  "taskmgr.registeredApps": "Зарегистрированные приложения",
  "taskmgr.state.focused": "В фокусе",
  "taskmgr.state.minimized": "Свёрнуто",
  "taskmgr.state.maximized": "Развёрнуто",
  "taskmgr.state.normal": "Обычное",
  "taskmgr.selected": "Выбрано: {title} ({id})",
  "taskmgr.summary": "{windows} · зарегистрировано приложений: {apps}",
  "taskmgr.summary.windows": "Открыто окон: {count}",
  "taskmgr.summary.windowsPlural": "Открыто окон: {count}",
  "taskmgr.systemUnavailable": "Системный API окон недоступен.",
  "taskmgr.selectTask": "Выберите задачу для завершения.",
  "taskmgr.refreshed": "Список задач обновлён.",
  "taskmgr.ended": "Задача завершена: {title} ({id}).",
  "taskmgr.endedUntitled": "Задача завершена: {id}.",

  // --- Recycle Bin -------------------------------------------------------
  "recycle.restore": "Восстановить",
  "recycle.restoreAll": "Восстановить все",
  "recycle.empty": "Очистить корзину",
  "recycle.emptyConfirm": "Очистить",
  "recycle.folder": "Папка",
  "recycle.file": "Файл",
  "recycle.column.name": "Имя",
  "recycle.column.original": "Исходное расположение",
  "recycle.column.deleted": "Удалено",
  "recycle.column.type": "Тип",
  "recycle.emptyMessage": "Корзина пуста.",
  "recycle.selected": "Выбрано: {name}",
  "recycle.selectToRestore": "Выберите элемент для восстановления.",
  "recycle.restoreFailed": "Не удалось восстановить: {error}",
  "recycle.restored": "Восстановлено: {name} в {path}.",
  "recycle.refreshed": "Корзина обновлена.",
  "recycle.alreadyEmpty": "Корзина уже пуста.",
  "recycle.confirmEmpty":
    "Безвозвратно удалить все элементы корзины ({count})? Это действие нельзя отменить.",
  "recycle.item": "элемент",
  "recycle.items": "элементов",
  "recycle.cancelled": "Очистка корзины отменена.",
  "recycle.emptyFailed": "Не удалось очистить корзину: {error}",
  "recycle.emptied": "Корзина очищена.",
  "recycle.restoredOne": "Восстановлен 1 элемент.",
  "recycle.restoredManyItems": "Восстановлено элементов: {count}.",
  "recycle.restoredMany":
    "Восстановлено: {restored}; не удалось: {failed}: {error}",

  // --- File Manager ------------------------------------------------------
  "fm.up": "Вверх",
  "fm.refresh": "Обновить",
  "fm.currentPath": "Текущий путь",
  "fm.breadcrumbs": "Путь к папке",
  "fm.newItemPlaceholder": "Имя нового файла или папки",
  "fm.newItemAria": "Имя нового файла или папки",
  "fm.newFile": "Новый файл",
  "fm.newFolder": "Новая папка",
  "fm.rename": "Переименовать",
  "fm.copy": "Копировать",
  "fm.cut": "Вырезать",
  "fm.paste": "Вставить",
  "fm.delete": "Удалить",
  "fm.folders": "Папки",
  "fm.ready": "Готово",
  "fm.ok": "ОК",
  "fm.directory": "Папка",
  "fm.loadingImage": "Загрузка изображения...",
  "fm.invalidImage": "Некорректное изображение",
  "fm.menu.open": "Открыть",
  "fm.menu.openWith": "Открыть с помощью...",
  "fm.openWith": "Открыть с помощью",
  "fm.openWith.message": "Открыть {name} с помощью:",
  "fm.openWith.remember": "Запомнить для .{ext}",
  "fm.import": "Импорт",
  "fm.status.sameFolder": "Элемент уже находится в этой папке",
  "fm.status.moved": "Перемещено: {name} в {path}",
  "fm.status.moveCancelled": "Перемещение отменено",
  "fm.status.itemCount": "Элементов: {count} в {path}",
  "fm.status.notDirectory": "Это не папка: {path}",
  "fm.status.enterFileName": "Введите имя файла",
  "fm.status.fileExists": "Файл уже существует: {path}",
  "fm.status.created": "Создано: {path}",
  "fm.status.enterFolderName": "Введите имя папки",
  "fm.status.selectToCopy": "Выберите элемент для копирования",
  "fm.status.copied": "Скопировано: {name}",
  "fm.status.selectToCut": "Выберите элемент для вырезания",
  "fm.status.cut": "Вырезано: {name}",
  "fm.status.clipboardEmpty": "Буфер обмена пуст",
  "fm.status.copiedTo": "Скопировано: {name} в {path}",
  "fm.status.renameCancelled": "Переименование отменено",
  "fm.status.deleteCancelled": "Удаление отменено",
  "fm.status.selectToRename": "Выберите элемент для переименования",
  "fm.rename.message": "Новое имя для {name}:",
  "fm.rename.aria": "Новое имя",
  "fm.status.selectToDelete": "Выберите элемент для удаления",
  "fm.delete.confirmFolder": "Удалить папку {name} и её содержимое?",
  "fm.delete.confirmFile": "Удалить {name}?",
  "fm.status.enterNewName": "Введите новое имя",
  "fm.status.renamed": "Переименовано: {oldName} в {newName}",
  "fm.status.deleted": "Удалено: {path} (перемещено в корзину)",
  "fm.status.nameUnchanged": "Имя не изменилось",
  "fm.status.nameEmpty": "Имя не может быть пустым",
  "fm.status.openedWith": "Открытие {name} в {app}",
  "fm.status.imported": "Импортировано файлов: {count}",
  "fm.status.importedSkipped":
    "Импортировано файлов: {count}, пропущено: {skipped}",

  // --- Notepad -----------------------------------------------------------
  "notepad.fileLabel": "Файл:",
  "notepad.filePathAria": "Путь к файлу",
  "notepad.new": "Создать",
  "notepad.open": "Открыть",
  "notepad.save": "Сохранить",
  "notepad.saveAs": "Сохранить как",
  "notepad.find": "Найти",
  "notepad.replace": "Заменить",
  "notepad.wrapAria": "Перенос строк",
  "notepad.wrap": "Перенос",
  "notepad.recent": "Недавние:",
  "notepad.recentAria": "Недавние файлы",
  "notepad.findPlaceholder": "Найти",
  "notepad.findAria": "Текст для поиска",
  "notepad.prev": "Назад",
  "notepad.next": "Далее",
  "notepad.replaceWithPlaceholder": "Заменить на",
  "notepad.replaceWithAria": "Заменить на",
  "notepad.replaceAll": "Заменить все",
  "notepad.close": "Закрыть",
  "notepad.documentAria": "Документ",
  "notepad.ready": "Готово",
  "notepad.modified": "Изменено",
  "notepad.recentPlaceholder": "Недавние файлы...",
  "notepad.opened": "Открыто: {path}",
  "notepad.saved": "Сохранено: {path}",
  "notepad.newDocument": "Новый документ",
  "notepad.unsavedTitle": "Несохранённые изменения",
  "notepad.discardMessage": "Отменить несохранённые изменения?",
  "notepad.discard": "Не сохранять",
  "notepad.saveAsMessage": "Сохранить документ в:",
  "notepad.pathEmpty": "Путь не может быть пустым",
  "notepad.searchEmpty": "Текст для поиска пуст",
  "notepad.notFound": "Не найдено: {query}",
  "notepad.found": "Найдено: {query}",
  "notepad.noChange": "Без изменений",
  "notepad.replacedOne": "Заменено вхождений: 1",
  "notepad.replacedMany": "Заменено вхождений: {count}",
  "notepad.wrapOn": "Перенос строк включён",
  "notepad.wrapOff": "Перенос строк выключен",
  "notepad.openPrompt": "Открытие: введите путь и нажмите Enter",

  // --- Paint -------------------------------------------------------------
  "paint.tool.pencil": "Карандаш",
  "paint.tool.line": "Линия",
  "paint.tool.rectangle": "Прямоугольник",
  "paint.tool.ellipse": "Эллипс",
  "paint.tool.fill": "Заливка",
  "paint.tool.eraser": "Ластик",
  "paint.fileLabel": "Файл:",
  "paint.imagePathAria": "Путь к изображению",
  "paint.save": "Сохранить",
  "paint.saveAs": "Сохранить как",
  "paint.open": "Открыть",
  "paint.download": "Скачать",
  "paint.clear": "Очистить",
  "paint.history": "История:",
  "paint.undo": "Отменить",
  "paint.undoTitle": "Отменить (Ctrl+Z)",
  "paint.redo": "Повторить",
  "paint.redoTitle": "Повторить (Ctrl+Y)",
  "paint.tools": "Инструменты:",
  "paint.colors": "Цвета:",
  "paint.custom": "Свой:",
  "paint.customColorAria": "Свой цвет",
  "paint.current": "Текущий:",
  "paint.zoom": "Масштаб:",
  "paint.zoomAria": "Масштаб",
  "paint.grid": "Сетка",
  "paint.gridTitle": "Показать или скрыть сетку пикселей",
  "paint.canvasAria": "Холст Paint",
  "paint.ready": "Готово",
  "paint.saveAsPathAria": "Путь для сохранения",
  "paint.status.undo": "Отменено",
  "paint.status.redo": "Повторено",
  "paint.status.filled": "Залито",
  "paint.colorAria": "Цвет {color}",
  "paint.status.color": "Цвет {color}",
  "paint.status.tool": "Инструмент: {tool}",
  "paint.status.zoom": "Масштаб {percent}%",
  "paint.gridOn": "Сетка включена",
  "paint.gridOff": "Сетка выключена",
  "paint.encodeFailed": "Не удалось закодировать холст в PNG",
  "paint.saved": "Сохранено: {path}",
  "paint.opened": "Открыто: {path}",
  "paint.downloaded": "Скачано: {fileName}",
  "paint.cleared": "Очищено",
  "paint.saveAsTitle": "Сохранить как",
  "paint.saveAsMessage":
    "Введите путь к PNG. Текущее изображение остаётся на холсте.",
  "paint.overwriteTitle": "Перезаписать файл?",
  "paint.overwriteMessage": "{path} уже существует. Перезаписать?",
  "paint.overwrite": "Перезаписать",
  "paint.invalidImage":
    "Некорректное изображение: {path} не является PNG data URL",
  "paint.couldNotOpen": "Не удалось открыть изображение",
  "paint.canvasUnavailable": "Canvas недоступен",
  "paint.couldNotDecode": "Не удалось декодировать PNG",
  "paint.couldNotDraw": "Не удалось нарисовать PNG",

  // --- calendar / time ---------------------------------------------------
  "calendar.month.0": "Январь",
  "calendar.month.1": "Февраль",
  "calendar.month.2": "Март",
  "calendar.month.3": "Апрель",
  "calendar.month.4": "Май",
  "calendar.month.5": "Июнь",
  "calendar.month.6": "Июль",
  "calendar.month.7": "Август",
  "calendar.month.8": "Сентябрь",
  "calendar.month.9": "Октябрь",
  "calendar.month.10": "Ноябрь",
  "calendar.month.11": "Декабрь",
  "calendar.day.0": "Воскресенье",
  "calendar.day.1": "Понедельник",
  "calendar.day.2": "Вторник",
  "calendar.day.3": "Среда",
  "calendar.day.4": "Четверг",
  "calendar.day.5": "Пятница",
  "calendar.day.6": "Суббота",
  "calendar.weekday.0": "Вс",
  "calendar.weekday.1": "Пн",
  "calendar.weekday.2": "Вт",
  "calendar.weekday.3": "Ср",
  "calendar.weekday.4": "Чт",
  "calendar.weekday.5": "Пт",
  "calendar.weekday.6": "Сб",
  "calendar.monthLabel": "{month} {year}",
  "time.date": "{day}, {date} {month} {year}",
  "time.dateTime": "{day}, {date} {month} {year} · {time}",

  // --- Settings ----------------------------------------------------------
  "settings.title": "Настройки",
  "settings.subtitle":
    "Изменения применяются сразу и сохраняются в этом браузере (localStorage).",
  "settings.section.appearance": "Оформление",
  "settings.section.system": "Система",
  "settings.section.data": "Данные",
  "settings.section.shortcuts": "Горячие клавиши",
  "settings.theme": "Тема",
  "settings.wallpaper": "Обои",
  "settings.custom": "Свой цвет",
  "settings.customWallpaper.aria": "Свой цвет обоев",
  "settings.customAccent.aria": "Свой цвет акцента",
  "settings.accentColor": "Цвет акцента",
  "settings.accentHelp":
    "Цвет акцента окрашивает активные заголовки окон, выделения, меню и рамки фокуса. Обои используют только сплошные цвета.",
  "settings.status.theme": "Тема: {theme}.",
  "settings.status.wallpaper": "Обои: {label}.",
  "settings.status.wallpaperSaved": "Цвет обоев сохранён.",
  "settings.status.accent": "Акцент: {label}.",
  "settings.status.accentSaved": "Цвет акцента сохранён.",
  "settings.startMode": "Режим запуска",
  "settings.startMode.aria": "Режим запуска",
  "settings.startMode.dos": "Оболочка DOS (по умолчанию)",
  "settings.startMode.gui": "Графический рабочий стол",
  "settings.status.startMode":
    "Режим запуска: {mode}. Применится при следующем запуске.",
  "settings.currentDateTime": "Текущие дата и время",
  "settings.currentDateTime.aria": "Текущие дата и время",
  "settings.clock24": "24-часовой формат часов на панели задач",
  "settings.status.clock24": "Часы на панели задач: 24-часовой формат.",
  "settings.status.clock12": "Часы на панели задач: 12-часовой формат.",
  "settings.installApp": "Установка приложения",
  "settings.install": "Установить DeskWeb",
  "settings.installed": "Установлено",
  "settings.installHelp":
    "Установите DeskWeb как отдельное приложение. Его можно запускать из меню «Пуск» или с домашнего экрана.",
  "settings.installHelpInstalled":
    "DeskWeb установлен и работает как приложение.",
  "settings.installHelpUnavailable":
    "Установка недоступна в этом браузере. Воспользуйтесь меню браузера, чтобы установить DeskWeb или добавить его на домашний экран.",
  "settings.installRequested": "Запрошено приглашение к установке.",
  "settings.installAccepted":
    "Установка подтверждена. Теперь DeskWeb может открываться как приложение.",
  "settings.installDismissed":
    "Установка отклонена. Попробуйте снова на этой странице.",
  "settings.installDismissedNext":
    "Установка отклонена. Попробуйте снова при следующем посещении.",
  "settings.installUnavailable": "Установка недоступна в этом браузере.",
  "settings.systemHelp":
    "Дата и время берутся с этого компьютера. Режим запуска сохраняется и применяется при следующем старте: GUI открывает рабочий стол после загрузки, DOS показывает оболочку как обычно.",
  "settings.language": "Язык",
  "language.en": "English",
  "language.ru": "Русский",
  "settings.language.aria": "Язык интерфейса",
  "settings.language.help":
    "Язык интерфейса меняется сразу. Выбор сохраняется в этом браузере.",
  "settings.language.status": "Язык: {language}.",
  "settings.data": "Данные",
  "settings.resetVfs": "Сбросить VFS...",
  "settings.resetVfs.confirm":
    "Удалить все файлы и восстановить заводской набор (C:\\DESKWEB и AUTOEXEC.BAT)? История оболочки и настройки сохранятся. После сброса рабочий стол перезагрузится.",
  "settings.resetVfs.yes": "Сбросить VFS",
  "settings.resetVfs.restoring": "Восстановление заводской файловой системы...",
  "settings.resetVfs.failed": "Не удалось сбросить VFS: {error}",
  "settings.resetVfs.restored":
    "Файловая система восстановлена до заводского набора. Перезагрузка...",
  "settings.filesystem": "Файловая система",
  "settings.resetVfs.help":
    "Сброс VFS восстанавливает исходные файлы. Он не очищает историю оболочки, недавние файлы Блокнота и настройки оформления.",
  "settings.backup.download": "Скачать резервную копию VFS",
  "settings.backup.restore": "Восстановить VFS из копии...",
  "settings.backup.confirm":
    "Восстановить файловую систему из резервной копии? Все текущие файлы и папки будут заменены.",
  "settings.backup.confirmYes": "Восстановить VFS",
  "settings.backup.preparing": "Подготовка резервной копии VFS...",
  "settings.backup.downloaded": "Резервная копия VFS скачана как {filename}.",
  "settings.backup.failed": "Не удалось создать копию VFS: {error}",
  "settings.backup.choose":
    "Восстановить VFS из {filename}? Все текущие файлы и папки будут заменены копией. После этого рабочий стол перезагрузится.",
  "settings.backup.loaded":
    "Файл копии {filename} загружен. Подтвердите восстановление.",
  "settings.backup.readFailed": "Не удалось прочитать файл копии: {error}",
  "settings.backup.cancelled": "Восстановление VFS отменено.",
  "settings.backup.none": "Файл резервной копии не выбран.",
  "settings.backup.restoring": "Восстановление VFS из копии...",
  "settings.backup.restoreFailed": "Не удалось восстановить VFS: {error}",
  "settings.backup.restored":
    "Файловая система восстановлена из копии. Перезагрузка...",
  "settings.backup.label": "Резервная копия VFS",
  "settings.backup.help":
    "Скачивание сохраняет текущие файлы как {filename}. Восстановление заменяет все текущие файлы и папки выбранной копией; после этого рабочий стол перезагружается. Оба действия выполняются локально и не используют сеть.",
  "settings.layout.reset": "Сбросить расположение окон...",
  "settings.layout.confirm":
    "Забыть сохранённые позиции окон и режим окон, затем перезагрузить рабочий стол? Файлы, история оболочки и оформление сохранятся.",
  "settings.layout.yes": "Сбросить расположение",
  "settings.layout.cleared": "Расположение окон сброшено. Перезагрузка...",
  "settings.layout.label": "Расположение окон",
  "settings.layout.help":
    "Сброс расположения окон забывает открытые окна, их позиции и режим плавающих/мозаичных окон. Файлы и настройки не затрагиваются.",
  "settings.shortcutsHelp":
    "Некоторые системные сочетания (Alt+Tab, Alt+F4, клавиша Meta) могут перехватываться операционной системой или браузером раньше, чем их увидит DeskWeb. Безопасные в браузере дубликаты работают везде.",
  "shortcuts.start": "Открыть или закрыть меню «Пуск»",
  "shortcuts.start.note": "ОС может перехватывать клавишу Windows/Meta.",
  "shortcuts.cycle": "Переключаться между видимыми окнами",
  "shortcuts.cycle.note": "ОС или браузер может перехватывать Alt+Tab.",
  "shortcuts.closeWindow": "Закрыть окно в фокусе",
  "shortcuts.closeWindow.note": "ОС может перехватывать Alt+F4.",
  "shortcuts.escape": "Закрыть меню, диалоги и оверлеи",
  "shortcuts.notepadFile":
    "Блокнот: создать, открыть, сохранить, сохранить как",
  "shortcuts.notepadFind": "Блокнот: найти и заменить",
  "shortcuts.paintHistory": "Paint: отменить и повторить",
  "shortcuts.fmRename": "Проводник: переименовать / удалить выбранный элемент",
  "shortcuts.fmClipboard": "Проводник: копировать, вырезать, вставить",
  "shortcuts.terminalClipboard":
    "Терминал и окно оболочки: копировать, вставить",
  "shortcuts.terminalComplete":
    "Терминал и оболочка DOS: дополнение команд и путей",
  "shortcuts.terminalHistory": "Терминал и оболочка DOS: история команд",
  "settings.confirm.cancel": "Отмена",
  "settings.theme.beige": "Бежевая",
  "settings.theme.classic": "Классический серый",
  "settings.wallpaper.theme": "Как в теме",
  "settings.wallpaper.beige": "Бежевые",
  "settings.wallpaper.gray": "Серые",
  "settings.wallpaper.teal": "Бирюзовые",
  "settings.wallpaper.navy": "Тёмно-синие",
  "settings.wallpaper.black": "Чёрные",
  "settings.accent.blue": "Синий",
  "settings.accent.teal": "Бирюзовый",
  "settings.accent.green": "Зелёный",
  "settings.accent.red": "Красный",
  "settings.accent.magenta": "Пурпурный",
};

/** Read the persisted interface language. Defaults to English. */
export function getLanguage(storage?: Storage): Language {
  return loadSettings(storage).language;
}

/**
 * Persist the interface language without notifying listeners. Use
 * `changeSettings({ language })` when the UI should switch immediately.
 */
export function setLanguage(language: Language, storage?: Storage): Language {
  const normalized: Language = language === "ru" ? "ru" : "en";
  updateSettings({ language: normalized }, storage);
  return normalized;
}

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

/**
 * Translate a key for an explicit language (or the current persisted one).
 * Missing Russian entries fall back to English, then to the key itself.
 */
export function translate(
  key: string,
  params?: TranslationParams,
  language: Language = getLanguage(),
): string {
  const primary =
    language === "ru" ? RUSSIAN_TRANSLATIONS : ENGLISH_TRANSLATIONS;
  const template = primary[key] ?? ENGLISH_TRANSLATIONS[key] ?? key;
  return interpolate(template, params);
}

/** Translate a key using the current persisted language. */
export function t(key: string, params?: TranslationParams): string {
  return translate(key, params);
}
