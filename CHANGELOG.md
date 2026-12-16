# Changelog

All notable changes to DeskWeb are documented in this file.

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
