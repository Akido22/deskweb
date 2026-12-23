# Changelog

All notable changes to DeskWeb are documented in this file.

## 0.13.0 «Beige» — 2026-12-23

### Added

- Notepad tabs: multiple documents per window, per-tab dirty state and
  undo/redo, close confirmation for modified tabs, active-tab window titles;
  New/Open/Recent/`onArgs` open a new tab.
- Notepad Markdown: dependency-free DOM renderer (headings, paragraphs,
  emphasis, lists, fenced/inline code, links, blockquotes, horizontal rules)
  with escaped user HTML and a Source/Preview toggle for `.md`/`.markdown`.
- Notepad Find in Files: query with current-folder or VFS-root scope,
  `path:line: snippet` results, 200-result limit, cancellation, binary
  skipping; clicking a result opens the file at the matching line.
- Paint layers: named layers with visibility, opacity, ordering, add,
  duplicate, delete, rename and move up/down; drawing targets the active
  layer, the display is a composite, and undo/redo covers drawing and layer
  operations.
- Paint formats: PNG and JPEG save/export with JPEG quality, JPEG opening,
  `.jpg`/`.jpeg` associations and image previews in File Manager.
- Clock/Calendar events: create, edit and delete events (title, date,
  optional time, note), month-grid day markers and an upcoming list, stored
  per profile in `ctx.storage` with a versioned envelope.
- Media Viewer application: PNG/JPEG/WebP/GIF images with zoom, fit, rotate
  and folder navigation, and MP3/WAV/OGG audio with play/pause, seek and
  volume through Blob URLs; clear errors for unsupported files.
- 0.13 browser E2E scenario covering Notepad tabs/Markdown, Paint layers and
  JPEG, calendar events and the Media Viewer, including reload persistence
  and profile isolation of events.

### Changed

- Default file associations now include `md`/`markdown` → Notepad,
  `jpg`/`jpeg` → Paint, and `webp`/`gif`/`mp3`/`wav`/`ogg` → Media Viewer.
- The built-in application set is twelve apps; Media Viewer is pinnable and
  appears in the Start menu and File Manager Open With.
- Bumped the version to 0.13.0 across the app, tests and verification scripts.

### Fixed

- File Manager image previews validate the actual image signature instead of
  only the `.png` name and support PNG, JPEG, GIF and WebP.

## 0.12.0 «Beige» — 2026-12-23

### Added

- Local profiles: separate VFS databases, settings, window layouts, shell
  state and application storage per profile, with migration of existing data
  into the Default profile.
- Virtual desktops (up to 9) with per-desktop windows, taskbar/Start menu
  switchers, `Ctrl+Alt+←/→` and `Ctrl+Alt+1–9`, plus creation, renaming and
  deletion in Settings.
- Session restore of open windows with their arguments, persisted in WM layout
  schema v2; a `restoreSession` toggle in Settings.
- Global search application covering VFS files, shell commands and
  applications; choosing a command inserts it into Terminal.
- Shared file clipboard between File Manager and shell (`clip`, `paste`) and
  drag-and-drop from File Manager into Notepad/Paint.
- Host VFS file dialogs `ctx.dialogs.openFile` / `saveFile`, used by Notepad,
  Paint and File Manager (confirmations); documented in `docs/APP_SDK.md`.
- Settings schema v3 with migration from v2/v1; English/Russian UI for the new
  controls; workspace browser E2E scenario.

### Changed

- Default profile keeps the pre-0.12 storage keys and IndexedDB database;
  other profiles namespace keys and use a separate database.
- Bumped the version to 0.12.0 across the app, tests and verification scripts.

## 0.11.0 «Beige» — 2026-12-23

### Added

- Host services in `AppContext`: namespaced `storage`, reactive `settings`,
  Promise-based `dialogs` and the shared event `bus`.
- Public App SDK (`src/sdk/`): `defineApp`, external app registration through
  `registerExternalApp`/`window.DeskWeb`, Start menu and shell `run` support,
  and external apps as File Manager handlers/file associations.
- Binary VFS schema v2: `readBinary`/`readBlob`/`writeBinary`,
  `ArrayBuffer`/`Blob` storage, IndexedDB blob-store, v1 → v2 snapshot
  migration, removal of the 1 MiB limit and binary PNG files in Paint.
- i18n dictionaries split into per-application namespaces.
- Browser E2E criterion: an external app writes a binary file, opens it from
  File Manager and keeps it across a page reload.

### Changed

- File Manager imports host files as bytes and previews PNG files via Blob
  URLs; the Recycle Bin copies files without text conversion.
- Bumped the version to 0.11.0 across the app, tests and verification scripts.

## 0.10.0 «Beige» — 2026-12-22

### Added

- Start menu live search with keyboard navigation and a no-results state.
- Taskbar pinning: right-click a Start menu app to pin or unpin it; pinned
  apps are persisted and shown as taskbar quick-launch buttons.
- Live English/Russian switching in Settings: open windows and app UIs are
  re-labeled in place without reloading the page.
- Shell environment variables and aliases are persisted across sessions
  (versioned `deskweb.shell.state` record); `CD` stays tied to the current
  directory.
- `del` now moves files to the Recycle Bin instead of deleting them
  permanently; directories are still rejected.
- File associations with an Open With dialog in File Manager; double-click
  and Open use the saved extension association, and "Remember for .EXT"
  persists a new choice.
- Host file import in File Manager: select local files, read text or images
  as data URLs, and save them into the current VFS directory with
  collision-safe names.
- Versioned settings (`deskweb.settings.v2`) with migration from the previous
  v1 record, plus a VFS snapshot migration seam for future schemas.
- Snapshot versioning tests, settings migration tests, live language-switch
  tests, pinning/search tests and import association tests.

### Changed

- Bumped the version to 0.10.0 across the app, tests and verification scripts.
- Settings now include `pinnedApps` and `fileAssociations`; the default
  associations are `.txt` → Notepad and `.png` → Paint.
- The browser acceptance script's empty-area File Manager check now dispatches
  the context-menu event against the list container so the check is
  independent of the current window height.

### Notes

- VFS snapshots remain schema version 1; the new migration registry is ready
  for a future schema bump and preserves existing IndexedDB data.
- An already-open File Manager context menu keeps its labels until reopened
  after a language switch; app dialogs preserve their state.

## 0.9.1 «Beige» — 2026-12-22

### Added

- README with desktop, BIOS and shell screenshots.
- `pnpm screenshots` script to regenerate the README images.
- CI now installs Chromium and runs the browser acceptance and offline/PWA
  verification scripts.

### Changed

- Browser detection now covers system browsers on Windows, Linux and macOS and
  falls back to the Playwright Chromium cache.
- Bumped the version to 0.9.1 across the app, tests and verification scripts.

### Fixed

- Unit tests no longer emit jsdom `HTMLCanvasElement.getContext()` warnings.

## 0.9.0 «Beige» — 2026-12-22

### Added

- BIOS POST prints `BIOS Version : 0.5.3` and reports logical CPU cores and
  approximate system RAM from `navigator.hardwareConcurrency` /
  `navigator.deviceMemory`, showing `unavailable` when the browser does not
  expose a valid value.
- File Manager: editable address bar with breadcrumbs and Refresh, New File,
  F2 and context-menu Rename, Copy/Cut/Paste, in-window delete confirmation,
  PNG image preview (text preview preserved), right-click context menus and
  drag-and-drop moves onto folder rows and the folder tree. Files open in
  Notepad (`.txt`) or Paint (`.png`) according to their extension.
- Notepad editing workflow: New with an in-window unsaved-changes confirmation,
  Save As dialog, modified indicator, Find/Replace panel, word-wrap toggle,
  synced line-number gutter, an 8-entry Recent files list persisted in
  `localStorage`, and window-scoped shortcuts (Ctrl+N/O/S/Shift+S/F/H).
- Paint saves the 320×200 canvas to the VFS as a PNG data-URL string, opens
  saved PNG images back into the canvas, and downloads a real PNG file to the
  computer. Drawing tools include Undo/Redo with a 40-step history and
  Ctrl+Z/Ctrl+Y shortcuts, Pencil/Line/Rectangle/Ellipse/Bucket Fill/Eraser, a
  custom color picker with a current-color indicator, a non-exported pixel grid
  overlay, 100%/200%/400% zoom, and an in-window Save As dialog with overwrite
  confirmation.
- Settings / Control Panel (`⚙️`): Appearance (Beige / Classic Gray themes,
  flat-color wallpaper presets, custom accent color), System (DOS shell or GUI
  start mode, live date and time, 12/24-hour taskbar clock), Data (VFS reset
  to the factory seed and window-layout reset, each with an in-window
  confirmation; shell history and appearance are kept), and a static keyboard
  shortcut reference. Appearance and start mode are saved in `localStorage`
  and restored during application start-up; the taskbar clock follows the
  chosen format.
- System applications: Task Manager (`📊`) lists open windows with their app
  id and focused/minimized/maximized/normal state and can end the selected
  task through a read-only `AppContext.system` window API; Clock (`🕒`) shows a
  live clock, the current date and a navigable month calendar with today
  highlighting and 12/24-hour support; Recycle Bin (`🗑️`) lists deleted files
  and folders with name, original path, deletion date and type, with restore,
  restore-all, refresh and confirmed empty actions.
- File Manager deletes now move files and folders to the Recycle Bin instead of
  removing them permanently. Recycle Bin data is stored in the hidden VFS
  service folder `C:\.deskweb-recycle` with an `_index.json` metadata file, so
  it survives reloads through IndexedDbVfs, is included in VFS backups and is
  hidden from normal root listings; the shell `del` command remains permanent
  by DOS semantics.
- Settings → Data: Download VFS backup saves the exported VFS JSON as
  `deskweb-backup.json`; Restore VFS from backup asks for overwrite
  confirmation, imports the chosen local JSON file and reloads the desktop.
- Window manager UX: keyboard shortcuts for cycling visible windows
  (Alt+Tab / Shift+Alt+Tab with a switcher overlay, Alt+F4 to close, Meta for
  the Start menu, Escape for overlays) plus browser-safe duplicates (Alt+Q /
  Shift+Alt+Q, Alt+W, F1) documented in the Start menu; edge snapping with a
  preview zone (left/right half, top maximize, taskbar-aware work area);
  taskbar context menus for window buttons and empty space; a minimize-all
  toggle that restores only the windows it minimized; and a polite,
  auto-dismissing toast stack for snap and minimize-all notifications.
- DOS shell expansion: `ren`, `tree`, `more`, `find`, `date`, `time`, `set`,
  `alias`, `unalias` and `history [pattern]` commands; `&&` and `|` operators
  (pipes feed stdin to the next command); `%VAR%` expansion; session-only
  environment variables and command aliases with recursion protection;
  Ctrl+Shift+C / Ctrl+Shift+V terminal clipboard shortcuts with fallbacks;
  shared-prefix Tab completion for commands, aliases, and paths. `more` is a
  simplified non-interactive pager that inserts `-- More --` markers every 20
  lines; aliases expand to a single command.
- PWA updates and installation: the service worker registers in prompt mode. A
  new version shows an accessible Reload/Later banner, first-run offline
  readiness is announced once, and `beforeinstallprompt` is captured early.
  Settings → System has an Install DeskWeb button with a fallback explanation
  when the browser offers no install prompt.
- Accessibility: visible `:focus-visible` outlines for interactive controls,
  Enter/Space activation of desktop icons, arrow/Home/End/Escape navigation in
  the Start menu, taskbar window buttons labelled with their title and pressed
  state, and dialog semantics plus accessible names for windows and their
  controls.
- Quality tooling: ESLint flat config for TypeScript, browser code and Node
  scripts, Prettier, `lint` / `format` / `format:check` / `check` scripts, and
  a GitHub Actions CI workflow running install, lint, format check, typecheck,
  tests and build without a browser.
- Interface localization: English (default) and Russian (`ru`) through a small
  key-based i18n module with `{name}` interpolation and English/key fallbacks.
  Settings → System has a Language selector; the choice is stored in settings
  (`localStorage`), reloads the page automatically to rebuild every window, and
  survives the reload. Start menu, taskbar, window controls and menus, desktop
  labels, Settings, About, and the Notepad, File Manager, Paint, Terminal,
  Calculator, Clock, Task Manager and Recycle Bin interfaces are translated.
  BIOS/POST, DOS shell output and file names stay English.

### Fixed

- The BIOS logo is clean four-line ASCII artwork.
- `exit` in the fullscreen shell powers off the emulated system with a halt
  screen; `Shutdown` still returns from the GUI to the DOS shell.

### Verification

- `pnpm lint` and `pnpm format:check`: successful.
- `pnpm test`: 259 tests across 11 files (including i18n coverage).
- `pnpm typecheck` and `pnpm build`: successful.
- `pnpm verify:offline`: service-worker offline reload and the PWA update
  banner flow (Later, reload, Reload) passed.
- `pnpm verify:acceptance`: 284 browser checks passed with no console errors,
  including switching to Russian, verifying translated Settings/Start
  menu/window titles, reload persistence, and switching back to English.

## 0.8.0 «Beige» — 2026-12-16

### Added

- Boot layer with six stages (`power-on`, `bios-post`, `logo`, `detect`,
  `ready`, `handoff`), BIOS POST lines, ASCII logo, skip handling,
  auto-continue, and the `Boot halted` screen.
- VFS with DOS-style paths, case-insensitive names, `Result`-based errors,
  seed tree, limits, JSON export/import, `MemoryVfs`, and persistent
  `IndexedDbVfs` with a 200 ms debounce.
- DOS shell with parser, `;` chains, `>` redirection, quoted paths, command
  history, Tab completion, `TerminalIO` abstraction, and all 0.8 commands.
- Window manager with a beige desktop, taskbar, Start menu, window focus,
  z-order, drag, resize, minimize/maximize/restore, floating/tiled modes,
  and layout persistence.
- Applications: Terminal, Notepad, Calculator, File Manager, Paint, and About.
- Persistence wiring for VFS writes, window layout, and shell history across
  page reloads.
- PWA manifest, generated PNG/maskable icons, service worker precache, and
  installable standalone metadata.
- Verification tooling: `verify:offline` and `verify:acceptance` browser
  scripts using Playwright Core.

### Fixed

- Keyboard focus returns to the fullscreen shell after a reload restores a
  Terminal window.
- Desktop icon labels are wide enough to show `File Manager` without
  truncation.
- Development tooling supports Node 20.19+ (`vitest` 4.1.12, `jsdom` 28.1.0).

### Verification

- `pnpm test`: 125 tests across 7 files.
- `pnpm typecheck` and `pnpm build`: successful.
- `pnpm verify:offline`: service-worker offline reload passed.
- `pnpm verify:acceptance`: 63 browser checks passed with no console errors.
