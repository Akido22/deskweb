# Contributing to DeskWeb

DeskWeb is a local-first, framework-free TypeScript application. Contributions
should keep it that way: no backend, no network calls at runtime, no heavy
runtime dependencies, no UI frameworks. Dev-only tooling for tests (Playwright,
axe-core, fake-indexeddb, jsdom) is fine when it is justified.

## Setup

Requirements: Node.js 20.19+, pnpm 12.

```powershell
pnpm install
pnpm dev          # http://localhost:5173/
```

Press `x` on the boot screen to skip POST, then `Enter`; type `win` in the
shell to open the GUI.

## Quality gates

Run before every commit that changes code, and all of them before a release:

```powershell
pnpm check              # lint + format:check + typecheck + unit tests
pnpm build              # tsc --noEmit + production build
pnpm verify:acceptance  # browser E2E (Chromium by default; engine selectable)
pnpm verify:a11y        # keyboard-only E2E + axe audit
pnpm verify:perf        # production bundle/timing budgets (builds dist itself)
pnpm verify:offline     # service worker/offline/update checks (uses dist)
```

- Browser scripts look for Chromium/Chrome/Edge; set `CHROME_PATH` to point at
  a specific executable. Engine selection for Chromium/Firefox is described in
  `docs/CROSS_BROWSER.md`.
- `verify:offline` expects `dist/` from the current source (`pnpm build`).
- Do not leave dev/preview servers running after checks.

## Before changing code

Read:

- `docs/ARCHITECTURE.md` — modules, data flow, storage keys;
- `docs/APP_SDK.md` — frozen v1 public contract (or `src/sdk/index.ts`);
- `docs/ACCESSIBILITY.md` and `docs/PERFORMANCE.md` — budgets and a11y rules;
- `AI_HANDOFF.md` — current state, pitfalls and history.

The `*_SPEC.md` files describe each layer; they are updated for 1.0 and remain
the quickest layer-level reference.

## Code conventions

- TypeScript strict; no `any` unless unavoidable, no unused locals/params.
- Keep DOM construction explicit and framework-free. All user-facing strings
  go through `src/i18n` namespaces (add both EN and RU entries).
- New UI must be keyboard-operable, have roles/labels and a visible focus ring.
- Do not break existing selectors, CSS classes or `data-*` attributes — browser
  and unit tests rely on them.
- Apps use `AppContext` services (`storage`, `settings`, `dialogs`, `bus`)
  instead of `localStorage` or host dialogs directly. Clean up subscriptions and
  timers in `dispose()`.
- External apps must import only `src/sdk` (`examples/hello-sdk-app.ts`).
  Do not add internal imports to the example.
- Persistence changes: update the relevant schema/version, add a migration and
  keep the data formats documented in `docs/ARCHITECTURE.md`.
- No new runtime dependencies without a strong reason; `idb` is currently the
  only one.

## Tests

- Unit tests live in `tests/*.test.ts` (Vitest + jsdom + fake-indexeddb).
  Add focused tests for bug fixes, storage failure modes and accessibility
  semantics (see `tests/sdk-contract.test.ts`, `tests/reliability.test.ts`).
- Browser scripts are standalone Node ESM files in `scripts/`. Add checks to
  the existing scenario that owns the area (acceptance, a11y, perf, offline)
  rather than creating overlapping scripts.
- For browser tests, prefer waiting for DOM/ARIA state over `sleep()`.
- A UI feature is done when the keyboard path, axe audit for the affected
  screen, unit tests and the relevant browser scenario are green.

## Commits and branches

Use Conventional Commits with a scope, small logical steps:

```text
feat(sdk): freeze App SDK v1 contract
feat(a11y): add keyboard E2E and axe audit
fix(storage): survive quota, corruption and reload races
docs: update architecture for 1.0
chore(release): 1.0.0 «Beige»
```

- Work in a feature/release branch; `main` is the deployed branch.
- Update `AI_HANDOFF.md` and `docs/ROADMAP.md` as work progresses.
- Do not bump the application version, edit `CHANGELOG.md` for an unreleased
  version or create a release tag except in the dedicated release step.

## Adding an application

- **External/SDK app**: use `src/sdk` only, validate with `defineApp`, register
  with `registerExternalApp` (or `window.DeskWeb.registerApp`), and follow
  `docs/APP_SDK.md`. This is the preferred way for third-party apps.
- **Built-in app**: add the module in `src/apps/`, register it in
  `src/apps/index.ts::registerBuiltinApps`, add i18n namespaces, Start menu
  metadata if needed, tests and acceptance coverage. Keep the public SDK
  unchanged.

## Release checklist (1.0.0)

1. All gates green (`check`, `build`, `verify:acceptance` in Chromium and
   Firefox, `verify:a11y`, `verify:perf`, `verify:offline`).
2. Update version references (search for the previous version string across
   `package.json`, `index.html`, `src/boot/post.ts`, `src/i18n/`,
   `src/vfs/memory.ts` seed README, tests and `scripts/verify-*.mjs`).
3. Update `CHANGELOG.md`, `README.md`, `AI_HANDOFF.md` and `docs/ROADMAP.md`.
4. Commit `chore(release): 1.0.0 «Beige»`, tag `v1.0.0`, push branch and tag.
5. Merge/deploy to `main` (GitHub Pages workflow) and verify the live demo
   shows the new version.
