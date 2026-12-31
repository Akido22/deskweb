# Changelog

All notable changes to DeskWeb are documented in this file.

## 1.5.0 «Amber» — 2026-12-31 — Service Pack 1, part 2

Terminal 2.0: a command registry with metadata and permission checks, local
and system utilities, `.bat` scripts with background tasks and `ping` as an
opt-in HTTP round-trip probe. This release completes Service Pack 1. The App
SDK stays at 1.1.0, the experimental `SystemApi` contract is unchanged
(`WindowManager.getSystemApi()` now exposes it to the shell), and settings
remain schema v3: `allowTerminalNetwork` is a new boolean with the safe default
`false`.

### Added

- Command registry (`src/shell/commands/registry.ts`, `catalog.ts`): one
  `CommandDefinition` per command (`name`, `aliases`, `summary`, `usage`,
  `category`, `permissions`, `completion`, handler). `help` groups 49 commands
  into seven categories, `help <cmd>` prints usage/category/aliases/permissions,
  `which` resolves names and aliases (`open`, `ps`, `batch`), `Usage:` messages
  and Tab completion read the same metadata; legacy `commands`, `getCommand`
  and `getCommandNames` exports are preserved.
- Permission checks before execution (`ShellOptions.permissionCheck`), deny by
  default; real shells use `isCommandPermissionGranted`, which reads the new
  `allowTerminalNetwork` setting (Settings → System, off by default, EN/RU).
  A command with the `network` permission is rejected with a hint and no
  `fetch` is made while the setting is off.
- Local file utilities: `head`, `tail` (`-n`), `wc`, `grep` (`-i`, `-n`),
  `sort` (`-r`), `fc`, `zip` and `unzip` (reusing the 1.2 archive code). Line
  utilities accept a file argument or piped stdin, cap file input at 1 MiB and
  output at 1000 lines / 64 KiB with a single truncation notice; `grep` exits 1
  without matches, `fc` exits 1 when files differ, `unzip` never overwrites.
- System utilities: `tasklist`/`ps` (open windows via `SystemApi` plus
  background tasks), `taskkill` (window id, app id or `task-N`), `start`/`open`
  (apps via `APP_OPEN_EVENT`, files via `FILE_OPEN_EVENT` and file associations,
  folders in File Manager), `df`, `mem`, `systeminfo`, `shutdown`
  (`POWER_OFF_EVENT`) and `reboot` (`RELOAD_REQUEST_EVENT`).
- Batch scripts (`src/shell/batch.ts`): `call`/`batch <file.bat>` with `rem`,
  `::`, labels, `@`, `echo on|off`, `set`, `%VAR%`, `%1..%9`, `%ERRORLEVEL%`,
  `if [not] exist|errorlevel|==`, `for %%x in (...) do`, `goto`, `call` (files
  and `:labels`), `exit /b` and `exit`; limits of 1000 executed statements and
  8 nested calls with clear error messages.
- Background tasks (`src/shell/tasks.ts`): `start /b <command...>` creates
  `task-N` with running/completed/failed/stopped state, shown by `tasklist`
  (`Background tasks (N):`) and stopped/removed by `taskkill task-N` through
  `AbortSignal`; up to 8 running and 32 kept tasks. `sleep <seconds>` (0–300,
  cancellable) is a small companion command for background work.
- `ping [-c count] [-w timeout_ms] <host|url>`: HTTP round-trip probe through
  `fetch` (GET, `no-store`, CORS mode) for http/https URLs only — explicitly
  “HTTP ping, not ICMP”, no ICMP or sockets. Per-probe timeout, 1–10 probes,
  explicit timeout and CORS/network error messages, Sent/Received/Lost and
  min/max/avg statistics; exit code 0 when at least one reply arrives.
- One compact acceptance scenario (25 checks): `help`/`help ping`/`which` →
  batch file saved through Notepad → `call PACK.BAT` with if/for/variables →
  `start /b sleep 60` visible in `tasklist` and stopped by `taskkill` → `ping`
  rejected without network permission → reload repeats the run and the
  rejection.

### Changed

- Product version 1.5.0 in boot/POST, shell `ver`/`about`/`help`, About,
  System info, terminal and power-off strings, seed files, tests, scripts and
  current documentation; codename remains Amber and the release title is
  1.5.0 «Amber» — Service Pack 1, part 2.
- `ShellContext` gained `registry`, `runtime`, `tasks`, `system?` and `signal?`;
  `Shell.executeScriptLine` runs a line without history and returns its exit
  code. `WindowManager.getSystemApi()` exposes the existing `SystemApi` to the
  shell; `main.ts` and the Terminal app wire it and the settings-backed
  permission gate.
- `docs/ARCHITECTURE.md` gained a “Shell 2.0 (1.5)” section; `SHELL_SPEC.md`
  documents the registry, permissions, limits, batch language, background tasks
  and the network probe; README, ROADMAP, AI_HANDOFF, SPEC headers and the
  performance, cross-browser and accessibility reports are updated.

### Verification

- `pnpm check` — 524 unit tests in 41 files, ESLint/Prettier/tsc green.
- `pnpm build` — production/PWA build successful.
- `pnpm verify:acceptance` — 405 checks PASS in Chromium and 405 in Firefox.
- `pnpm verify:a11y` — 32 checks, 7 screens, 0 axe violations.
- `pnpm verify:perf` — 7/7 (entry 30.90 kB gzip, total JS 146.35 kB gzip, CSS
  10.74 kB gzip, boot 501 ms, windows 3/4/6 ms).
- `pnpm verify:offline` — PASS.
- No new runtime dependencies; no network access unless the user enables
  “Allow terminal network access”.

### Compatibility

- Existing commands, pipes, redirection, aliases and variables keep their
  behaviour; all unit tests and acceptance, a11y, perf and offline checks from
  1.4 remain green (the 1.4 Windows 3.11 scenario is unchanged).
- App SDK 1.1.0 and settings schema v3 are unchanged; `allowTerminalNetwork`
  and `programManager` default to `false` for existing records.

## 1.4.0 «Amber» — 2026-12-31 — Service Pack 1, part 1

Windows 3.11 skin, pixel icons, per-profile desktop shortcuts and the optional
Program Manager shell. This is the first part of Service Pack 1; Terminal 2.0
is planned for 1.5.0. The App SDK stays at 1.1.0, and the experimental
`SystemApi` gains an optional `createDesktopShortcut` method. Settings remain
schema v3: `programManager` is a new boolean with the safe default `false`, so
existing profiles need no explicit migration.

### Added

- Windows 3.11 theme (`win311`) built from CSS tokens: 16-colour palette,
  raised/sunken bevels, local system font stack, teal desktop, title bar,
  system button, real menu bar, Size box, classic buttons, WebKit/Firefox
  scrollbars, dialogs, toasts and context menus. Beige, Classic Gray and Dark
  keep their previous palettes. Switching themes live clears tokens from the
  previous skin and persists the choice in the profile.
- System menu (Restore, Minimize, Maximize, Close, Next) on the title-bar icon
  and `Alt+Space`, and a Window menu (Next window, Minimize all, Restore all,
  Tile/Float windows, Close). Both use real window-manager actions, disabled
  states derived from live state, arrow/Home/End/Enter/Space/Escape support and
  clamp to the viewport.
- Own pixel SVG icon set (`src/ui/app-icons.ts`): 16-colour, 16×16 glyphs
  rendered at 16/32 px for all 12 built-in apps and Program Manager groups,
  used by desktop, Start menu, taskbar pinned/window buttons and title bars;
  external applications keep their emoji fallback. No external images, fonts,
  network or heavy dependencies.
- Desktop shortcuts stored per profile under `deskweb.desktop.shortcuts`
  (`version: 1`): create app shortcuts from the Start menu or desktop context
  menu, file shortcuts from File Manager or the desktop dialog; launch via
  double click/Enter/Space (files follow file associations), inline rename
  (F2), delete (Delete), Open/Rename/Delete context menu, Pointer Events drag
  snapped to free grid cells, auto-arrange on resize, ARIA/focus-visible and
  validation of damaged data. The six legacy desktop icons remain.
- Program Manager mode (`programManager`): Main, Accessories and Games groups
  with pixel icons; groups open by double click/Enter; applications launch by
  double click/Enter/Space; minimized windows of the active desktop appear as
  icons at the bottom and restore on click; taskbar and normal desktop icons
  are hidden while enabled; the work area is recalculated and windows reflow;
  Settings → Windows 3.11 toggles the mode and the state survives reload.
- Context-menu accessibility: focus moves to the first enabled item, arrow/
  Home/End/Enter/Space/Tab/Escape navigation, focus return/fallback after
  Escape or actions, localized `aria-label` values and DOM cleanup on close.
- Live-language coverage for the new Settings section, menus, shortcut dialog,
  Program Manager groups/minimized icons and window chrome; EN/RU dictionaries
  keep key parity.
- One compact acceptance scenario: `win311` → create/open a desktop shortcut →
  Program Manager → launch Notepad from a group → minimize/restore from the
  bottom icon → minimize again → reload with theme, mode, shortcut and icon
  preserved.

### Changed

- Product version 1.4.0 in boot/POST, shell `ver`/`about`, About, terminal and
  power-off strings, seed files, tests, scripts and current documentation;
  codename remains Amber and the release title is 1.4.0 «Amber» — Service Pack
  1, part 1.
- Settings adds a Windows 3.11 section for the Program Manager toggle; existing
  v3 records without `programManager` normalize to `false` without a schema
  bump.
- `SystemApi` (experimental, additive) gained optional
  `createDesktopShortcut({ kind, appId?, path?, label? })` for system apps such
  as File Manager; the stable App SDK surface is unchanged at 1.1.0.
- Motion policy: no new animations were added; the existing global
  `motion.css` switch disables animation/transition under
  `prefers-reduced-motion: reduce` and `reducedMotion: true`.

### Verification

- `pnpm check` — 514 unit tests in 36 files, ESLint/Prettier/tsc green.
- `pnpm build` — production/PWA build successful.
- `pnpm verify:acceptance` — 380 checks in Chromium and 380 in Firefox.
- `pnpm verify:a11y` — 32 checks, 7 axe screens, 0 critical/serious violations.
- `pnpm verify:perf` — 7/7 budgets (entry JS 30.90 kB gzip, total JS 137.21 kB
  gzip, CSS 10.74 kB gzip, boot 513 ms, window opens 4/4/7 ms).
- `pnpm verify:offline` — service worker offline reload and SW-failure notice
  passed.

## 1.3.0 «Amber» — 2026-12-30

Workspace UX: the desktop becomes comfortable on phones and touch screens,
gets a dark theme, optional UI sounds and reduced-motion control, video in
Media Viewer, Calendar reminders, per-desktop wallpapers and a compact taskbar.
The App SDK stays at 1.1.0; the experimental `SystemApi` gains one optional
desktop-wallpaper method. Settings and WM layout remain schema-compatible
(new fields have safe defaults, layout v2 stores optional desktop wallpapers).

### Added

- Dark theme (`dark`) with a full token palette for desktop, taskbar, windows,
  fields, text, focus rings, dialogs and all built-in applications; Beige and
  Classic Gray keep their previous colours. Settings switches themes live and
  stores the choice in the profile; `meta[name="theme-color"]` follows.
- Optional WebAudio UI sounds (open/close/minimize/restore/notify) synthesized
  without audio files or network; off by default, lazy AudioContext unlocked
  only by a user gesture, safe no-op without WebAudio. Settings toggle EN/RU.
- Reduced-motion preference (`reducedMotion` in Settings) plus support for
  `prefers-reduced-motion: reduce`; window opening fade and dialog animation
  are disabled and the preference persists in the profile.
- Pointer Events drag/resize for mouse, touch and pen with pointer capture,
  primary-pointer isolation and cancellation; `touch-action: none` on titlebar
  and resize handle; larger resize hit area (24 px, 36 px on touch/narrow
  screens), larger window controls, adaptive 32/44 px taskbar, mobile
  near-full-screen window layout at ≤ 768 px and viewport-resize clamping.
- Compact taskbar mode (icon-only, narrower buttons) toggled live in
  Settings → Appearance and persisted in the profile.
- Per-desktop wallpaper colour in Settings → Desktops with "Use global" reset,
  stored in WM layout v2 and applied on desktop switch/restore; desktop
  rename/switch/delete remain available.
- Media Viewer video mode for MP4, WebM and Ogg video via Blob URL with native
  `<video controls playsinline>`; MP4/WebM/OGV associations, Theora-aware Ogg
  detection (plain Ogg audio stays audio) and a clear error for unsupported
  codecs.
- Calendar reminders for timed events: in-app actionable toast with
  "Snooze 5 min" when Notifications permission is not granted, system
  `Notification` when it is; persisted `remindedFor`/`snoozeUntil` state avoids
  duplicates after reload, and missed events are not replayed on reopen.
- One compact 1.3 acceptance scenario: dark theme → touch resize/drag → video
  in Media Viewer → Calendar reminder → desktop rename/wallpaper → reload.

### Changed

- Product version 1.3.0 in boot/POST, shell, About, i18n, seed files, tests,
  scripts and current documentation; codename remains Amber.
- Built-in applications are emitted as a separate chunk that is fetched before
  boot, keeping the entry bundle at 21.26 kB gzip while total JS stays at
  125.72 kB gzip; boot → shell and window-open timings remain within budget.
- Settings schema v3 gains optional `sounds`, `reducedMotion` and
  `compactTaskbar` boolean fields with defaults (`false`) for existing data;
  default file associations add `mp4`, `webm`, `ogv`.
- English/Russian strings cover themes, sound/motion, touch-friendly taskbar,
  desktop wallpapers, video labels/errors and Calendar reminders.
- Window opening motion is a short opacity fade that does not shift geometry.

### Fixed

- Switching desktops from Settings could immediately switch back because the
  click bubbled to the hidden Settings window and re-focused its old desktop;
  window click-focus now ignores hidden windows.
- Window opening animation no longer replays after restore or changes the
  measured window rectangle; it is disabled under reduced motion.

### Verification

- `pnpm check`: 503 unit tests in 35 files; `pnpm build` green.
- `pnpm verify:acceptance`: 370 checks in Chromium and 370 in Firefox.
- `pnpm verify:a11y` (32 checks, 7 screens, 0 axe violations),
  `pnpm verify:perf` (7/7) and `pnpm verify:offline` (PASS).

## 1.2.0 «Amber» — 2026-12-26

VFS 2: the local filesystem moves to OPFS blob storage, a safe v3 schema and
desktop-file interop. The App SDK stays at 1.1.0 (additive, unchanged in this
release); existing 1.1 data migrates automatically with a pre-migration backup.

### Added

- OPFS blob-store behind the `BlobStore` interface, scoped under
  `navigator.storage.getDirectory()/deskweb/vfs-<scope>` per VFS database, with
  feature detection and transparent IndexedDB blob-store fallback.
- VFS snapshot and IndexedDB manifest schema v3 (`format: "deskweb.vfs"`,
  explicit base64 encoding, recalculated sizes), migrations v1→v2→v3 and a
  per-profile `backups` store populated before automatic migration/rewrite.
- File System Access folder mounting in File Manager: read-only/read-write
  modes, persisted handles, relative path display, permission re-request,
  browse/preview and read-write file copy; disabled-state without the API.
- ZIP export of a selected VFS file/folder and ZIP/TAR import into the current
  folder; shared `.dapp` ZIP reader with configurable limits, stored-only ZIP
  writer, TAR USTAR/GNU/PAX reader, path/duplicate/size/link protections and
  preflight without overwriting existing files.
- Persistent file version history: the latest 10 versions per path for
  overwrites and deletions, File Manager History dialog with preview and
  restore; restoring records the overwritten current file as a new version.
- Recursive directory copy/move with `AbortSignal`, progress reporting and
  File Manager progress/cancel UI; atomic commit via a separately built tree.
- Quota/persistence failure handling for copy/move: `E_QUOTA`/`E_IO`, rollback
  to the pre-operation tree and the existing user-visible storage banner.
- One compact 1.2 acceptance block: save file → ZIP export → import → restore
  version → copy folder → reload (362 checks in Chromium and Firefox).

### Changed

- Product version 1.2.0 in boot/POST, shell, About, i18n, seed files, tests,
  scripts and current documentation; codename remains Amber.
- IndexedDB VFS database and manifest are version 3 (stores `fs`, `blobs`,
  `backups`); old v2 manifests and v1/v2 snapshots are backed up and migrated.
- File Manager now includes Host folder, Export ZIP/Import archive, History
  and transfer-progress controls with English/Russian strings and ARIA.
- Quality reports and handoff/roadmap describe the 1.2.0 release and measured
  verification results.

### Fixed

- ZIP parsing for File Manager shares the `.dapp` reader instead of duplicating
  it; default `.dapp` limits and error codes are unchanged.
- A failed quota/persistence flush after copy/move no longer reports success
  or leaves partially copied data in the live filesystem.

## 1.1.0 «Amber» — 2026-12-24

Applications catalog and permissions: external `.dapp` packages become
installable, profile-scoped applications that run in an opaque-origin sandbox.
The release codename changed from Beige to Amber; the colour theme `beige` and
its stored key remain unchanged. App SDK 1.1 is additive to the frozen v1
contract, and existing 1.0 data formats remain compatible.

### Added

- `.dapp` package format: validated manifest (`id`, SemVer `version`, `icon`,
  whitelisted `permissions`, safe `entry`), JSON and dependency-free ZIP
  containers (stored/deflate, CRC-32, pre-extraction limits, traversal/ZIP64/
  symlink/encryption rejection).
- Per-profile `.dapp` registry in its own IndexedDB database
  (`deskweb-dapps` / `deskweb-dapps-profile-<id>`): install, strict-semver
  update, enable/disable, uninstall, payload integrity checks and a subscriber
  API.
- Versioned per-app storage (`deskweb.dapp.<id>`) with JSON-only values, a key
  limit, explicit schema versions and atomic synchronous migrations.
- Permission model: every requested permission starts denied; explicit
  request/grant/deny/revoke/revokeAll; `network` is never implied and requires
  its own grant. Grants persist per profile and are pruned on update/uninstall.
- Guarded host-service facades for VFS, storage, dialogs, clipboard,
  notifications and network: permission is re-checked on every call, so
  revocation affects already-issued handles.
- Opaque-origin iframe sandbox (`sandbox="allow-scripts"` without
  `allow-same-origin`), strict meta CSP, local-script/style/image inlining,
  `window.deskweb` bootstrap, source/origin-checked `postMessage` broker with
  a 30-method whitelist and argument validation, and a WM toast for host
  notifications.
- Settings → Applications: install/update from a `.dapp` file or `http(s)`
  URL, installed list, Open, enable/disable, confirmed uninstall, and
  per-permission Allow checkboxes; English/Russian strings, keyboard support
  and ARIA semantics.
- App SDK 1.1.0 (additive): `parseDappManifest`, `parseDappPackage`,
  `loadSandboxApp`, `installExternalDappPackages`, `getDappPermissionBridge`,
  `DappSdkError`, `DAPP_RPC_METHODS`, `.dapp`/bridge types and the
  `window.DeskWeb.packages`/`registerPackage` host queue. Examples:
  `examples/sandbox-hello.dapp.json`, `examples/load-sandbox-app.ts`.
- Acceptance block and tests for install/launch/permission denial, opaque
  origin without host DOM/`localStorage`, grant/revoke, reload, URL install
  and profile isolation (352 checks in Chromium and Firefox).

### Changed

- Product version 1.1.0 throughout boot/POST, shell, About, i18n, seed files,
  tests, scripts and current documentation.
- Codename `Amber` replaces `Beige` for the current release line; the Beige
  colour theme and its persisted `beige` key are unchanged.
- BIOS boot branding is `ULS 0.5.3` with the three-line ULS artwork logo
  (previously `DeskWeb BIOS v1.0.0 «Beige»` with four-line ASCII art).
- The Start menu rebuilds its application list when the dapp registry changes;
  Settings uses the same active `DappRuntime` as the sandbox.

### Fixed

- Opening a `.dapp` from Settings no longer lets the click bubble back and
  refocus the Settings window over the new app window.
- `.dapp` JSON parsing accepts ArrayBuffers from another realm (iframes/tests).

## 1.0.0 «Beige» — 2026-12-24

Stabilization and public release. The App SDK v1 and the data formats are
frozen from this release.

### Added

- App SDK v1: a frozen public contract in `src/sdk` with `SDK_VERSION`
  (`"1.0.0"`), `window.DeskWeb.version`, stable/experimental surface markers,
  contract tests in `tests/sdk-contract.test.ts`, and a v1 `docs/APP_SDK.md`.
- Accessibility: keyboard-only E2E and axe-core audit (`pnpm verify:a11y`)
  covering the shell, desktop/Start menu, Notepad, Paint, Settings and host
  dialogs; ARIA roles/labels for windows, taskbar groups, tabs, layers and
  dialogs; focus moves into the active window; visible focus ring.
- Performance budgets: `pnpm verify:perf` measures production bundle size,
  boot → shell and window-open timings against documented budgets
  (`docs/PERFORMANCE.md`).
- Reliability: a synchronous `flushSync()` pending VFS snapshot protects the
  last change on an immediate reload/tab close; IndexedDB/quota failures,
  damaged data and a failed service-worker registration show a clear,
  dismissible `SystemNoticeBanner` (EN/RU) without blocking startup
  (`docs/RELIABILITY.md`).
- Cross-browser verification: `DESKWEB_BROWSER=chromium|firefox` selects the
  engine in all browser scripts; CI runs acceptance in Chromium and Firefox
  (`docs/CROSS_BROWSER.md`).
- Documentation for 1.0: `docs/ARCHITECTURE.md`, `CONTRIBUTING.md`,
  `docs/ACCESSIBILITY.md`, `docs/PERFORMANCE.md`, `docs/RELIABILITY.md`,
  `docs/CROSS_BROWSER.md`, updated README, `HARNESS_PROMPT.md` and the
  `*_SPEC.md` layers.

### Changed

- Version 1.0.0 across the app, boot/POST, shell, i18n, seed VFS README, tests
  and verification scripts.
- `IndexedDbVfs.flush()` now reports persistence failures; backup restore and
  VFS reset surface them as errors, and pending/migration rewrite failures no
  longer fail startup.
- Corrupted IndexedDB VFS manifests are reported and rewritten with a fresh
  seed tree instead of being logged only.
- `verify:acceptance` reloads immediately after an SDK app writes a file (no
  debounce sleep), relying on the new pending snapshot.

### Fixed

- Accessibility audit findings: Start menu container semantics
  (`dialog` + inner `menu`), keyboard focus after switching from the shell to
  the GUI, nested interactive controls in Notepad tabs and Paint layers, and
  WCAG 2.2 target sizes.
- VFS data loss when a reload or tab close happened within the 200 ms
  IndexedDB debounce window.
- Service worker registration errors now produce a user-visible notice while
  the app keeps starting.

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
