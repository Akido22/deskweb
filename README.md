# DeskWeb 1.5.0 «Amber»

DeskWeb is a local-first retro operating system that runs entirely in the
browser: a BIOS-style boot screen, a DOS shell, a Windows-like window manager,
a virtual file system and a small set of desktop applications. There is no
backend and no account; files and settings stay in the browser.

**1.5.0 is Service Pack 1, part 2 — and completes Service Pack 1** — Terminal
2.0: a command registry with metadata and permissions, local and system
utilities, `.bat` scripts with background tasks and the opt-in HTTP `ping`. It
includes the 1.4 Windows 3.11 skin, pixel icons, desktop shortcuts and optional
Program Manager.

**Live demo:** https://akido22.github.io/deskweb/

## Screenshots

<p align="center">
  <img src="docs/screenshots/desktop.png" alt="DeskWeb desktop with the Start menu open" width="880">
</p>

| BIOS boot | DOS shell |
| --- | --- |
| <img src="docs/screenshots/boot.png" alt="ULS BIOS boot screen" width="420"> | <img src="docs/screenshots/shell.png" alt="DeskWeb DOS shell" width="420"> |

## Features

- **BIOS boot and power-off**: POST screen, hardware hints, skip to the shell
  or boot straight into the GUI.
- **Terminal 2.0 (fullscreen shell and Terminal app)**: the classic commands
  (`dir`, `cd`, `copy`, `move`, `del`, `type`, `mkdir`, `ren`, `tree`, `more`,
  `find`, `date`, `time`, `set`, `alias`, `history`, `win`, `exit`) plus a
  command registry with categories, aliases, `help <command>`, `which` and
  permission checks. Local utilities: `head`, `tail`, `wc`, `grep`, `sort`, `fc`,
  `zip`, `unzip` (bounded output: 1000 lines / 64 KiB). System tools:
  `tasklist`/`ps`, `taskkill`, `start`/`open`, `df`, `mem`, `systeminfo`,
  `shutdown`, `reboot`. Pipes, `&&`, variables and tab completion (including
  option hints) still work; environment variables and aliases are saved across
  sessions, and `del` moves files to the Recycle Bin.
- **Batch scripts and background tasks**: `.bat`/`.cmd` files run with `call`
  (or `batch`) and support `rem`, `set`, `%VAR%`, `%1..%9`, `%ERRORLEVEL%`,
  `if exist`/`not exist`/`errorlevel`/`==`, `for %%x in (...) do`, `goto`/labels,
  `call` (files and `:labels`), `exit /b`; execution is bounded to 1000
  statements and 8 nested calls. `start /b <command...>` runs a background task
  (`task-N`) that is listed by `tasklist`, shows running/completed state, and is
  stopped by `taskkill task-N` (for example `start /b sleep 30`).
- **Opt-in network probe**: Settings → System → “Allow terminal network access”
  (off by default, EN/RU) unlocks commands with the `network` permission. Without
  it they are rejected with a hint and nothing is fetched. `ping [-c count]
  [-w timeout_ms] <host|url>` measures HTTP round-trip time with `fetch`,
  explicitly reports “HTTP ping, not ICMP”, handles timeouts and CORS/network
  errors; no ICMP or sockets are used.
- **Window manager**: overlapping windows, Pointer Events drag/resize for mouse,
  touch and pen, enlarged touch hit areas, minimize, maximize, snapping,
  Alt+Q/Alt+W window switching, taskbar menus and toasts. Narrow touch
  viewports get a mobile window layout and adaptive taskbar; the taskbar also
  has an optional compact icon-only mode. The Start menu has live search and
  per-app taskbar pinning.
- **Windows 3.11 skin (`win311`)**: 16-colour token palette, 3D bevels, local
  system font, title bar, system menu, real Window menu bar, Size box, classic
  buttons, scrollbars, dialogs, toasts and context menus. Settings has a
  Windows 3.11 section; Beige, Classic Gray and Dark remain unchanged.
- **Pixel icon set**: own 16/32 px SVG icons on a 16-colour grid for every
  built-in app and Program Manager group, with the previous emoji fallback for
  external applications; no external images or icon fonts.
- **Desktop shortcuts**: create app shortcuts from the Start menu or the
  desktop context menu, and file shortcuts from File Manager or the desktop
  dialog; files open through their association. Rename (F2), delete (Delete),
  drag along the grid, arrange and relaunch work per profile.
- **Program Manager (optional)**: enable it in Settings → Windows 3.11 to use
  Main, Accessories and Games groups instead of desktop icons. Apps launch by
  double click/Enter, minimized windows remain icons at the bottom, the taskbar
  is hidden, and the mode and minimized icons survive reload.
- **Workspaces**: local profiles with separate files, settings, layouts, shell
  state and pinned apps; up to 9 virtual desktops per profile, each with an
  optional own wallpaper; optional session restore that reopens windows with
  their file/path arguments.
- **Global search**: one window searches VFS files, shell commands and
  applications; choosing a command inserts it into Terminal.
- **App SDK 1.1 (additive to v1)**: the frozen public entry (`src/sdk`) for
  external applications — `defineApp`, `registerExternalApp`,
  `window.DeskWeb.registerApp`, `AppContext` services (storage, settings,
  dialogs, bus), host-page registration, file associations/file handlers and
  `.dapp` helpers (`parseDappPackage`, `loadSandboxApp`,
  `getDappPermissionBridge`, `window.DeskWeb.registerPackage`). See
  [docs/APP_SDK.md](docs/APP_SDK.md), [examples/hello-sdk-app.ts](examples/hello-sdk-app.ts)
  and [examples/sandbox-hello.dapp.json](examples/sandbox-hello.dapp.json).
- **Installable `.dapp` applications**: validated JSON/ZIP packages, a
  per-profile registry with versioned app storage, explicit permissions,
  opaque-origin iframe sandbox with CSP and RPC broker, Settings
  installation/permission management, and additive SDK 1.1 loaders.
- **Files between apps**: a shared file clipboard (File Manager and shell
  `clip`/`paste`) and drag-and-drop from File Manager into Notepad or Paint.
- **Host dialogs**: Notepad, Paint and File Manager use the same VFS-aware
  open/save/confirmation dialogs from `ctx.dialogs`.
- **Virtual file system (VFS 2)**: manifest in IndexedDB plus OPFS blob store
  (IndexedDB fallback), schema v3 with automatic v1/v2 migration and
  pre-migration backups, Recycle Bin, file previews, VFS backup/restore, and
  host file import from File Manager.
- **File Manager interop**: mount a real folder read-only/read-write via File
  System Access (including permission re-request and read-write file copy),
  export a selected file/folder to ZIP, import ZIP/TAR into the current
  folder, browse and restore the latest 10 versions of a file, and copy/move
  folders recursively with progress and cancel.
- **Applications**: Notepad (multi-document tabs with per-tab undo/redo,
  Markdown Source/Preview, Find in Files, find/replace, word wrap, line
  numbers, recent files), Paint (layer stack with visibility/opacity/order,
  PNG and JPEG save/open/download with quality, drawing tools, undo/redo,
  zoom), Media Viewer (PNG/JPEG/WebP/GIF with zoom, fit, rotate and folder
  navigation; MP3/WAV/OGG with play/pause, seek and volume; MP4/WebM/OGG video
  with native controls), File Manager, Calculator, Terminal, Settings, Task
  Manager, Clock/Calendar (profile-scoped events with in-app or system
  reminders and snooze), Recycle Bin and About. File Manager supports image
  previews, Open With and persistent file associations.
- **Persistence and PWA**: window layout, shell history, settings and files
  survive reloads; the app can be installed and used offline.
- **Storage resilience**: a synchronous pending snapshot protects the last VFS
  change on an immediate reload/tab close; quota errors, unavailable
  IndexedDB, damaged data and a failed service-worker registration show a
  clear dismissible notice (EN/RU) and do not block startup. Copy/move waits
  for persistence and rolls back the tree when a quota error occurs. See
  [docs/RELIABILITY.md](docs/RELIABILITY.md).
- **English and Russian UI** with live language switching, Beige, Classic Gray,
  Dark and Windows 3.11 themes, accent color, DOS/GUI startup mode and keyboard
  shortcuts.
- **Sound and motion preferences**: optional short WebAudio UI cues (off by
  default, no audio files or network) and a reduced-motion setting that works
  alongside `prefers-reduced-motion`.
- **Accessible by design**: keyboard-only E2E and axe-core audits cover the
  shell, desktop, Start menu, Notepad, Paint, Settings and host dialogs;
  windows, taskbar groups, tabs, layers, dialogs, system/Window/context menus,
  shortcuts and Program Manager expose ARIA roles/labels and keyboard paths.
  See [docs/ACCESSIBILITY.md](docs/ACCESSIBILITY.md).

## Quick start

Requirements: Node.js 20.19 or newer and pnpm 12.

```powershell
pnpm install
pnpm dev
```

Open `http://localhost:5173/`. On the boot screen press `x` to skip the POST
wait and `Enter` to continue. Type `win` in the shell to open the desktop.

## Production and PWA

```powershell
pnpm build
pnpm preview
```

Open `http://localhost:4173/`. After the first load the service worker serves
the app offline.

GitHub Pages deployment is built by `.github/workflows/pages.yml` on every push
to `main` and is served from `https://akido22.github.io/deskweb/`. The Pages
build sets `DESKWEB_BASE=/deskweb/` so assets, the manifest and the service
worker resolve under the project sub-path; local builds keep the root base.

## Verification

```powershell
pnpm check              # lint, format, typecheck and unit tests
pnpm build              # typecheck + production build
pnpm verify:acceptance  # browser acceptance checks
pnpm verify:a11y        # keyboard-only E2E + axe-core audit
pnpm verify:perf        # bundle size and timing budgets (builds dist)
pnpm verify:offline     # service worker + offline/PWA checks (needs dist)
pnpm screenshots        # regenerate README screenshots
```

The browser checks use an installed Chromium, Chrome or Edge. Set `CHROME_PATH`
to point at a specific executable; otherwise DeskWeb looks for system browsers
and Playwright's Chromium. Firefox and the CI matrix are covered by
[docs/CROSS_BROWSER.md](docs/CROSS_BROWSER.md). CI runs the browser checks on
Linux in Chromium and Firefox.

## Project layout

```text
src/
  boot/          BIOS POST, logo, boot flow
  kernel/        app registry/context, event bus, host services, dialogs
  shell/         parser, command registry, batch scripts, background tasks, terminal I/O, completion
  wm/            windows, taskbar, Start menu, snapping, toasts
  ui/            own pixel SVG icons (16/32 px, 16-colour palette)
  vfs/           VFS, OPFS/IDB blob stores, host folders, archives, history
  apps/          Notepad, Paint, Calculator, File Manager and system apps
  sdk/           public App SDK v1.1 (define/register, .dapp, window.DeskWeb)
  dapps/         .dapp packages, profile registry, permissions and sandbox
  sound/         optional WebAudio UI cues
  settings/      themes, startup mode, backups, vocabulary
  profiles/      local profiles, key/database namespaces
  persistence/   pagehide flush coordination for VFS and window layout
  pwa/           install and update prompts
  i18n/          English/Russian translation namespaces
tests/           Vitest unit tests
scripts/         browser verification and screenshot tooling
docs/            screenshots and architecture/quality reports
```

Documentation: [architecture](docs/ARCHITECTURE.md),
[App SDK v1.1](docs/APP_SDK.md), [accessibility](docs/ACCESSIBILITY.md),
[performance](docs/PERFORMANCE.md), [reliability](docs/RELIABILITY.md),
[cross-browser matrix](docs/CROSS_BROWSER.md),
[contributing](CONTRIBUTING.md), [roadmap](docs/ROADMAP.md).
Handoff notes and current state live in [AI_HANDOFF.md](AI_HANDOFF.md);
historical changes are in [CHANGELOG.md](CHANGELOG.md).

## Browser support

DeskWeb targets modern Chromium-based browsers and Firefox. Some OS shortcuts
(`Alt+Tab`, `Alt+F4`, the Windows key) may be intercepted by the browser, so
DeskWeb also provides its own alternatives such as `Alt+Q`, `Alt+W` and `F1`.
Browser UI shortcuts are listed in Settings.

## Status

Current version: **1.5.0 «Amber» — Service Pack 1, part 2** — Terminal 2.0:
command registry with categories, aliases and permissions; `help`/`which`;
local utilities (`head`, `tail`, `wc`, `grep`, `sort`, `fc`, `zip`, `unzip`)
and system tools (`tasklist`/`ps`, `taskkill`, `start`/`open`, `df`, `mem`,
`systeminfo`, `shutdown`, `reboot`); `.bat` scripts with background tasks; and
the opt-in HTTP `ping` controlled by Settings → “Allow terminal network access”.
This release completes Service Pack 1 and builds on 1.4 (Windows 3.11 skin,
pixel icons, desktop shortcuts, Program Manager) and 1.3 (Workspace UX). The
App SDK contract remains 1.1.0 (additive to v1); settings stay schema v3
(`allowTerminalNetwork` and `programManager` default to off) and existing data
migrates/normalizes in place.
