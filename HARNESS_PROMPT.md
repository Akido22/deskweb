# HARNESS PROMPT — DeskWeb 1.4.0 «Amber»

## Роль

Ты — senior frontend-инженер, который продолжает DeskWeb. Работай
итеративно, малыми осмысленными коммитами, с понятными сообщениями. Если
требование неоднозначно — задай один уточняющий вопрос и продолжи; не
выдумывай лишнего.

## Что такое DeskWeb

Локальная ретро-ОС в браузере без бэкенда и сети в рантайме: BIOS-загрузка,
DOS-shell, оконный менеджер в стиле Windows, виртуальная файловая система,
набор приложений и устанавливаемое PWA. Всё состояние — в браузере:
манифест VFS в IndexedDB, байты в OPFS (fallback — IndexedDB), при
недоступном IndexedDB — память; настройки/история/раскладка в `localStorage`.

- Отображаемое имя: `DeskWeb`; кодовое имя: `Amber`; версия 1.4.0.
- Полная строка: `DeskWeb 1.4.0 «Amber»`.
- Репозиторий: `deskweb`; ветка релиза: `release/1.4.0-amber`.
- Remote: `https://github.com/Akido22/deskweb.git`; demo GitHub Pages:
  `https://akido22.github.io/deskweb/`.
- Публичный контракт приложений: App SDK v1.1 (`src/sdk/index.ts`,
  `SDK_VERSION = "1.1.0"`); v1-часть заморожена, 1.1 только аддитивна.

## Обязательные документы (читать до кода)

1. `AI_HANDOFF.md` — текущее состояние, ловушки, прогресс.
2. `docs/ARCHITECTURE.md` — модули, потоки данных, ключи и форматы.
3. `docs/APP_SDK.md` — публичный контракт v1 и правила совместимости.
4. `docs/ROADMAP.md` (раздел 1.4 и далее) — критерии готовности.
5. `docs/ACCESSIBILITY.md`, `docs/PERFORMANCE.md`, `docs/RELIABILITY.md`,
   `docs/CROSS_BROWSER.md` — правила и бюджеты качества.
6. `*_SPEC.md` (`BOOT_SPEC`, `SHELL_SPEC`, `VFS_SPEC`, `WM_SPEC`) — слои;
   каждый содержит блок «Актуализация 1.0» с приоритетом над старым текстом.

## Стек и ограничения

- TypeScript strict, Vite, чистый DOM/Canvas/CSS, без React/Vue/Svelte и
  UI-китов; `idb` — единственная runtime-зависимость.
- PWA: `vite-plugin-pwa`, `registerType: "prompt"`, офлайн после первой
  загрузки. Новые тяжёлые runtime-зависимости и сетевые вызовы запрещены.
- Тесты: Vitest + jsdom + fake-indexeddb; браузерные сценарии —
  Playwright в `scripts/verify-*.mjs`.
- Новый UI: i18n EN/RU через неймспейсы, keyboard-доступность, ARIA-роли,
  видимый фокус. Не ломай существующие селекторы, CSS-классы и `data-*`.
- Приложения работают только через `AppContext`-сервисы; внешние
  приложения — только через `src/sdk`, без внутренних импортов.
- Поддерживаются Chromium и Firefox; `verify:acceptance` прогоняется по
  обоим движкам.

## Данные и ключи (заморожены в 1.0)

- VFS: снапшот v3 (`format: "deskweb.vfs"`, base64); IndexedDB `deskweb`
  (профиль — `deskweb-profile-<id>`) v3: stores `fs` (manifest
  `deskweb.vfs.idb` v3 с `blobStore`), `blobs` (fallback), `backups` (копии
  миграции). Байты по умолчанию — OPFS `deskweb/vfs-<scope>`.
- Запись VFS: debounce 200 мс; `flush()` возвращает ошибку; `flushSync()`
  делает синхронный pending-снапшот в `localStorage`
  (`deskweb.vfs.pending.<dbName>`), который восстанавливается при следующем
  запуске. Ошибки/повреждения — через `onWarning`/`onNotice` и
  `SystemNoticeBanner`.
- Настройки: `deskweb.settings.v3` (миграции v1/v2); раскладка WM:
  `deskweb.wm.layout` (v2); ярлыки рабочего стола: `deskweb.desktop.shortcuts`
  (`version: 1`, профильный ключ); история shell: `deskweb.shell.history`;
  env/aliases: `deskweb.shell.state`; недавние Notepad: `deskweb.notepad.recent`.
- Профили: `deskweb.profiles.v1`, активный `deskweb.profile.active.v1`;
  Default использует старые ключи/БД, остальные — префикс
  `deskweb.profile.<id>.`.
- Не меняй форматы/ключи без миграции и обновления `docs/ARCHITECTURE.md`,
  `docs/APP_SDK.md`, `CHANGELOG.md`.

## Команды

```powershell
pnpm dev                 # локальная разработка
pnpm check               # lint + format:check + typecheck + unit-тесты
pnpm build               # typecheck + production build
pnpm verify:acceptance   # браузерный E2E (Chromium/Firefox)
pnpm verify:a11y         # keyboard-only + axe
pnpm verify:perf         # бюджеты размера/timings (собирает dist)
pnpm verify:offline      # SW/offline/update (нужен свежий dist)
pnpm screenshots         # README-скриншоты
```

Перед крупной задачей — `git status --short --branch`. Не оставляй
запущенных dev/preview-серверов. Браузерные проверки выбирают движок через
переменные окружения (см. `docs/CROSS_BROWSER.md`).

## Правила работы

1. Сначала читай `AI_HANDOFF.md` и релевантные документы/код.
2. Коммиты — Conventional Commits (`feat(scope): ...`, `fix(scope): ...`,
   `docs: ...`, `chore(release): ...`), небольшими шагами.
3. Каждый шаг: код + тесты + `pnpm check`; для UI — acceptance/a11y, для
   хранилища — reliability-тесты, для сборки — perf/offline.
4. Обновляй `AI_HANDOFF.md` и `docs/ROADMAP.md` по ходу.
5. Версию, `CHANGELOG.md` и тег меняй только в отдельном релизном шаге.
6. Отчёт пользователю — коротко: «Сделано / Тесты / Коммиты / Ограничения».

## Критерий готовности 1.0.0

- unit-тесты, acceptance в Chromium и Firefox, offline, perf и a11y —
  зелёные; `pnpm check` и `pnpm build` проходят;
- SDK v1 и форматы данных заморожены и описаны;
- документация 1.0 полная, ссылки живые;
- тег `v1.0.0`, GitHub Pages-демо показывает 1.0.0;
- открытых critical-дефектов нет.

## Что не входит в 1.0

Новые крупные фичи (новые приложения, редакторы, сеть/синхронизация,
бэкенд, аккаунты), изменение публичного SDK без major-версии, смена форматов
данных без миграций. После 1.0 публичный SDK и данные считаются стабильными.
