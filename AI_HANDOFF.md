# AI Handoff — DeskWeb 1.5.0 «Amber»

Ты — ИИ-разработчик, который продолжает проект DeskWeb. Этот файл можно
использовать как готовый промт: он описывает, что уже сделано, как устроен
проект, что нельзя ломать и куда двигаться дальше.

Пользователь общается по-русски и предпочитает краткие отчёты. Код, имена
файлов, команды и идентификаторы — на английском.

> **Статус на 2026-12-31.** DeskWeb **1.5.0 «Amber» — Service Pack 1, часть 2**
> выпущен: Terminal 2.0 — реестр команд с метаданными и правами, локальные
> (`head`, `tail`, `wc`, `grep`, `sort`, `fc`, `zip`, `unzip`) и системные
> (`tasklist`/`ps`, `taskkill`, `start`/`open`, `df`, `mem`, `systeminfo`,
> `shutdown`, `reboot`) утилиты, `.bat`-скрипты с фоновыми задачами и `ping`
> как opt-in HTTP-проба. Все 7 шагов вехи 1.5 выполнены, Service Pack 1
> завершён; тег `v1.5.0`, ветка `release/1.5.0-amber` и `main` запушены,
> GitHub Pages показывает 1.5.0. App SDK остаётся 1.1.0 (additive к v1), схема
> настроек — v3 (`allowTerminalNetwork` — boolean, default false). История
> 1.4/1.3/1.2/1.1/1.0 и план 1.6–2.3 сохранены ниже и в `docs/ROADMAP.md`.

> Детали 1.1: формат/парсер — `docs/DAPP_FORMAT.md`, реестр и storage —
> `docs/DAPP_REGISTRY.md`, права — `docs/DAPP_PERMISSIONS.md`, песочница и
> broker — `docs/DAPP_SANDBOX.md`, Settings UI — `docs/DAPP_MANAGEMENT.md`,
> SDK 1.1 — `docs/APP_SDK.md`. Кодовое имя текущей линии — **Amber** (ранее
> Beige); цветовая тема Beige и её ключ `beige` остаются без изменений.

## 0. Прогресс вехи 1.0 (ветка `release/1.0.0-beige`)

- **Шаг 1 (SDK 1.0) — сделано.** `src/sdk/version.ts` (`SDK_VERSION = "1.0.0"`,
  `SDK_MAJOR_VERSION`), публичные экспорты расширены типами сервисов/VFS/
  настроек, `window.DeskWeb.version`; experimental: `AppContext.system`,
  `SystemApi`, `SystemWindow`. Контрактные тесты —
  `tests/sdk-contract.test.ts`. `docs/APP_SDK.md` переписан под v1.
- **Шаг 2 (a11y) — сделано.** `scripts/verify-a11y.mjs` (`pnpm verify:a11y`):
  keyboard-only E2E + axe-core (dev-dep 4.14.1) по 7 экранам, 0 нарушений.
  Исправления: Start menu теперь `dialog` + внутренний `menu`
  (`start-menu-list`), фокус при shell → GUI уходит в окно/Start, Notepad
  вкладки (`notepad-tab-button[role=tab]`, закрытие клавишей `Delete`), Paint
  слои (`paint-layer-option[role=option]`, видимость клавишей `V`), палитра
  24 px. Отчёт — `docs/ACCESSIBILITY.md`; шаг в CI.
- **Шаг 3 (perf) — сделано.** `scripts/verify-perf.mjs` (`pnpm verify:perf`):
  автосборка + `vite preview`; бюджеты на entry JS (120 kB gzip), total JS
  (150 kB), CSS (16 kB), boot → shell (2500 ms) и открытие окна (500 ms).
  Факт: entry 87.2 kB gzip, boot ~263 ms, открытие ~2–3 ms. Ленивая загрузка
  не внедрялась — не нужна по замерам. Отчёт — `docs/PERFORMANCE.md`; шаг в CI.
- **Шаг 4 (надёжность) — сделано.** `IndexedDbVfs.flushSync()` синхронно
  кладёт pending-снапшот в `localStorage` (`deskweb.vfs.pending.<dbName>`),
  `create()` его восстанавливает и дописывает в IndexedDB; acceptance больше
  не ждёт debounce перед reload. `flush()` возвращает ошибку, `onWarning`
  сообщает о `corrupted`/`persist-error`, boot прокидывает `onNotice`, а
  `SystemNoticeBanner` показывает понятные EN/RU-сообщения (IndexedDB,
  повреждённые данные, квота, сбой SW). `restoreVfsFromBackup`/reset
  обрабатывают ошибку flush. Тесты: `tests/vfs.test.ts`,
  `tests/boot.test.ts`, `tests/reliability.test.ts`, SW-failure в
  `verify:offline`. Отчёт — `docs/RELIABILITY.md`.
- **Шаг 5 (документация) — сделано.** `docs/ARCHITECTURE.md` (модули, потоки
  данных, ключи/форматы), `CONTRIBUTING.md`, README (SDK/a11y/reliability/perf,
  структура), `HARNESS_PROMPT.md` переписан под 1.0, в `*_SPEC.md` добавлены
  блоки «Актуализация 1.0» и исправлены версии/устаревшие утверждения.
  `docs/APP_SDK.md` v1 — шаг 1. CHANGELOG и бамп версии — в шаге 7.
- **Шаг 6 (кроссбраузерность) — сделано.** `scripts/browser-utils.mjs`:
  `DESKWEB_BROWSER=chromium|firefox` (алиасы chrome/edge/ff), поиск и
  `launchBrowser()` для обоих движков; `verify-acceptance`, `verify-a11y`,
  `verify-perf`, `verify-offline`, `capture-screenshots` переведены на него.
  CI: отдельный job-матрица `acceptance` `[chromium, firefox]`; Chromium-job
  по-прежнему гоняет a11y/perf/offline. Отчёт — `docs/CROSS_BROWSER.md`.
  Локально 2026-12-24: Chromium — acceptance 335, a11y 32 (0 axe), offline и
  perf PASS; Firefox — acceptance 335, a11y 32, offline PASS. Edge на машине
  не установлен, Safari на Windows недоступен — ручной прогон не выполнялся,
  это зафиксировано в `docs/CROSS_BROWSER.md`.
- **Шаг 7 (релиз 1.0.0) — сделан.** Версия 1.0.0 во всех местах, запись в
  `CHANGELOG.md`, тег `v1.0.0`, push ветки/тега и main, проверка GitHub Pages.

## 0.1. Прогресс вехи 1.1 (ветка `release/1.1.0-beige`)

- **Шаг 1 (формат `.dapp`) — сделан.** `src/dapps/manifest.ts` валидирует
  manifest: строгий id, SemVer 2.0.0, whitelist разрешений
  (`vfs.read`, `vfs.write`, `dialogs`, `storage`, `clipboard`, `notifications`,
  `network`), лимиты и безопасный относительный `entry`. `src/dapps/package.ts`
  читает JSON-контейнер (`schema: "deskweb.dapp"`, `version: 1`) и ZIP;
  `src/dapps/zip.ts` поддерживает stored/deflate (0/8), проверяет пути, размеры
  до распаковки, фактический объём потока и CRC-32, отклоняет шифрование,
  ZIP64, symlink/спецфайлы, дубликаты и multi-disk. Новых зависимостей нет.
  `permissions` — только запрос; парсер не исполняет код и ничего не разрешает.
  Документация — `docs/DAPP_FORMAT.md`, 55 unit-тестов —
  `tests/dapp-package.test.ts`.
- **Шаг 2 (реестр установленных и per-app storage) — сделан.**
  `src/dapps/registry.ts` (`DappRegistry`: install/update/enable/disable/
  uninstall, SemVer-порядок, подписка, защитные копии, атомарные транзакции)
  и `src/dapps/app-storage.ts` (`DappStorage`: namespace
  `deskweb.dapp.<id>`, JSON-only, версия схемы, явные синхронные миграции с
  атомарным откатом). Метаданные, payload и storage — в отдельной IndexedDB
  на профиль: `deskweb-dapps` (Default) / `deskweb-dapps-profile-<id>`;
  `profileDappDbName()` и удаление базы при удалении профиля добавлены в
  `src/profiles/store.ts`. Документация — `docs/DAPP_REGISTRY.md`, 32 теста —
  `tests/dapp-registry.test.ts`, `tests/dapp-storage.test.ts`. WM/UI/SDK
  реестр пока не используют; песочница, UI и SDK — шаги 4–7.
- **Шаг 3 (модель разрешений) — сделан.** `src/dapps/permissions.ts` —
  `DappPermissionManager`: гранты по умолчанию пусты, `request()` только
  возвращает ожидающие разрешения, `grant()`/`deny()`/`revoke()`/`revokeAll()`
  явно меняют их, `assert()` сверяет текущий manifest и грант на каждом
  вызове; `network` не следует из других прав. Гранты лежат в store
  `permissions` профильной IndexedDB (`DAPP_DB_VERSION = 2`), переживают
  reload, изолированы профилями, очищаются при update с удалённым правом и
  атомарно удаляются вместе с приложением. `src/dapps/service-guards.ts` —
  `guardVfs`/`guardStorage`/`guardDialogs`/`guardClipboard`/
  `guardNotifications`/`guardNetwork`/`guardDappServices`; проверка идёт на
  каждом вызове до делегирования, поэтому отзыв действует на уже выданный
  handle. Документация — `docs/DAPP_PERMISSIONS.md`, 13 тестов —
  `tests/dapp-permissions.test.ts`, `tests/dapp-service-guards.test.ts`.
  Песочница/broker подключены на шаге 4, UI прав — на шаге 5; SDK
  разрешения пока не использует — шаг 6.
- **Шаг 4 (песочница и RPC-broker) — сделан.** `src/dapps/sandbox-document.ts`
  собирает `srcdoc` с meta CSP (`default-src 'none'`, `connect-src 'none'`,
  без `unsafe-eval`), встраивает локальные classic-скрипты/стили/картинки и
  удаляет внешние/опасные узлы. `src/dapps/sandbox-broker.ts` — протокол
  `deskweb.dapp.rpc` v1, bootstrap `window.deskweb`, whitelist 30 методов,
  строгая проверка аргументов, `DappSandboxBroker` (проверка
  `event.source === iframe.contentWindow`, `event.origin === "null"`,
  ready-очередь событий, map ошибок). `src/dapps/sandbox.ts` — `DappRuntime`:
  регистрирует включённые `.dapp` как `AppDefinition` до `wm.mount()`,
  монтирует iframe `sandbox="allow-scripts"` (без `allow-same-origin`),
  использует guarded-сервисы, отправляет notifications в `wm.notify()`.
  `src/main.ts` создаёт WM/shell сразу и открывает runtime асинхронно;
  `onAppsChanged` → `wm.refreshApps()` → `StartMenu.refreshApps()` обновляет
  существующее меню после install/update/enable. Документация —
  `docs/DAPP_SANDBOX.md`, 13 тестов — `tests/dapp-sandbox.test.ts` и тест
  обновления Start menu в `tests/sdk.test.ts`. UI добавлен на шаге 5,
  SDK 1.1 — на шаге 6, реальная браузерная sandbox-проверка — шаг 7.
- **Шаг 5 (UI управления `.dapp`) — сделан.** Settings → Applications
  (`[data-settings-section="dapps"]`): установка/обновление из файла и по
  URL (`fetch` с `credentials: "omit"`, только http/https), список с
  иконкой/id/версией/состоянием, Open через `APP_OPEN_EVENT`,
  enable/disable, удаление с `ctx.dialogs.confirm`, просмотр и
  grant/revoke каждого запрошенного права чекбоксами. EN/RU-ключи
  `settings.dapps.*`, нативные label/fieldset/checkbox/button, Enter в
  URL-поле, общий `role="status"`. `src/dapps/runtime-instance.ts` —
  state hub, через который Settings использует те же `DappRuntime`/registry/
  permission manager, что и sandbox; `main.ts` публикует runtime/ошибку,
  switch профиля очищает и закрывает его. CSS — `src/apps/apps.css`.
  Документация — `docs/DAPP_MANAGEMENT.md`; компактные тесты —
  `tests/dapp-ui.test.ts` (2) и обновления expected-разделов/i18n. Версия,
  SDK и CHANGELOG не менялись; шаги 6–7 впереди.
- **Шаг 6 (SDK 1.1) — сделан.** `SDK_VERSION = "1.1.0"`, major остался `1`;
  все восемь runtime-экспортов v1 сохранены. `src/sdk/dapps.ts` +
  `src/sdk/index.ts`: `parseDappManifest`, `parseDappPackage`,
  `loadSandboxApp`, `installExternalDappPackages`, `getDappPermissionBridge`,
  `DappSdkError`, `DAPP_RPC_METHODS` и типы `.dapp`/`DeskWebDappBridge`/
  `DappPermissionBridge`/`InstalledDapp`. `window.DeskWeb` аддитивно получил
  `packages`/`registerPackage`; `main.ts` выгружает очередь после открытия
  runtime. `docs/APP_SDK.md` обновлён под v1.1; добавлены
  `examples/sandbox-hello.dapp.json` и `examples/load-sandbox-app.ts`;
  контрактные тесты проверяют v1+1.1 surface, пример, загрузку, bridge и
  очередь. Версия продукта/CHANGELOG/тег не менялись — шаг 7.
- **Шаг 7 (E2E и релиз 1.1.0) — сделан.** В `scripts/verify-acceptance.mjs`
  добавлен `.dapp`-сценарий (установка из файла и URL, отказ/выдача/отзыв
  прав, opaque-origin sandbox без DOM/`localStorage` хоста, Start menu,
  reload, изоляция профилей); `verify:acceptance` — **352 проверки** в
  Chromium и Firefox. `pnpm check` — 482 unit-теста (26 файлов), `pnpm build`
  — успешно, `verify:a11y` — 32 проверки/7 экранов/0 axe, `verify:perf` — 7
  проверок в бюджете (entry 106.5 kB gzip, total JS 108.6 kB, boot 481 ms),
  `verify:offline` — PASS. Версия продукта 1.1.0 проставлена в текущих
  surface-строках, `CHANGELOG.md` получил раздел 1.1.0 «Amber», создан тег
  `v1.1.0`; ветка и тег запушены, GitHub Pages проверен на 1.1.0.

## 0.2. Прогресс вехи 1.2 (ветка `release/1.2.0-amber`)

- **Шаг 1 (OPFS blob-store) — сделан.** `src/vfs/blob-store.ts` вводит
  `BlobStore` (`put/get/delete/list`) и `IndexedDbBlobStore` (прежний store
  `blobs`). `src/vfs/opfs-blob-store.ts` добавляет `OpfsBlobStore`:
  `navigator.storage.getDirectory()/deskweb/vfs-<scope>/<blobId>`, где scope
  свой для каждой VFS-БД (профиля); есть feature detection
  (`isOpfsSupported`) и fallback на IndexedDB при отсутствии или отказе OPFS.
  `IndexedDbVfs` остаётся владельцем манифеста в `fs/root` (на момент шага 1 —
  версия 2; шаг 2 поднял её до v3) и теперь пишет в него
  `blobStore: "opfs" | "indexeddb"`. Старые манифесты без поля
  читаются из IDB и при доступном OPFS один раз переносятся; новые blobs
  пишутся до публикации манифеста, старые удаляются после успешной фиксации.
  Если манифест уже указывает на OPFS, а OPFS недоступен, `create()` бросает
  ошибку, не перезаписывая данные seed-деревом. Публичный интерфейс `Vfs` не
  менялся. Новых зависимостей нет. Тесты — `tests/vfs-blob-store.test.ts` (2):
  контракт OPFS, reload, fallback, миграция legacy-манифеста и защита
  недоступной OPFS-ФС. `pnpm check` — 484 unit-теста (27 файлов), `pnpm build`
  — зелёный; дополнительно `pnpm verify:acceptance` (Chromium) — 352/352
  проверок на реальном OPFS-пути. Версия, CHANGELOG и тег не менялись.

- **Шаг 2 (VFS v3 и миграция) — сделан.** `VFS_SNAPSHOT_VERSION = 3`;
  v3-снапшот содержит `format: "deskweb.vfs"` и `encoding: "base64"` у
  файлов, размеры пересчитываются из декодированных байтов.
  `migrateVfsV1ToV2` теперь возвращает именно v2, добавлен
  `migrateVfsV2ToV3`; `deserializeVfs` принимает цепочку v1→v2→v3 и проверяет
  формат текущей версии. IndexedDB-манифест и БД подняты до версии 3;
  добавлен store `backups`. Перед автоматической миграцией (raw snapshot
  v1/v2, pending старой версии, manifest v2 или смена blob-store) пишется
  `VfsMigrationBackup` (`kind: "deskweb.vfs.migration-backup"`, `source`,
  `fromVersion`, `snapshot`); при ошибке записи копии `create()` не
  перезаписывает данные. После успешной миграции повторное открытие v3 не
  создаёт новых backup. Тесты: 2 новых unit-теста (v2→v3 с текстом,
  бинарным файлом и вложенностью; backup + идемпотентный повтор),
  существующие migration-тесты обновлены под v3. `pnpm check` — 486
  unit-тестов (27 файлов), `pnpm build` — зелёный; дополнительно
  `pnpm verify:acceptance` (Chromium) — 352/352 проверок. Версия, CHANGELOG и
  тег не менялись.

- **Шаг 3 (File System Access API) — сделан.** `src/vfs/host-folder.ts`:
  feature gate `showDirectoryPicker`, выбор реальной папки в режимах
  `read`/`readwrite`, сохранение handle в профильной IndexedDB
  `<vfs-db>-host`, `queryPermission`/`requestPermission`, листинг, чтение и
  запись. В File Manager — панель `.fm-host`: путь `Host: <папка>\...`,
  переключатель режима, повторный запрос доступа, отключение, навигация и
  просмотр файлов; копирование файлов в реальную папку доступно только в
  read-write. Без API кнопка disabled и показывается понятная причина.
  `profileHostDbName`/`removeProfileData` очищают host-БД при удалении
  профиля. EN/RU и `role="status"`. 1 unit-тест
  (`tests/host-folder.test.ts`); `pnpm check` — 487 unit-тестов (28 файлов),
  `pnpm build` — зелёный; существующий Chromium acceptance — 352/352. Новых
  E2E нет; нативный picker вручную не проверялся. Версия, CHANGELOG и тег не
  менялись.

- **Шаг 4 (ZIP/TAR import/export) — сделан.** `src/vfs/archive.ts`: stored
  ZIP-writer, TAR-parser (USTAR/GNU long name/PAX), ZIP/TAR import,
  `collectVfsArchive` (выбранный файл или папка с вложенностью) и
  `importArchiveToVfs` (preflight без перезаписи, rollback при сбое).
  `readDappZip` переиспользован и получил опциональные лимиты/валидатор путей;
  defaults `.dapp` не изменены. Защита: `../`, абсолютные пути, symlink и
  спецзаписи, дубликаты, лимиты 256 файлов / 16 MiB на файл / 32 MiB всего.
  File Manager: `Export ZIP` для выбранного элемента и `Import archive` в
  текущую папку, EN/RU. 2 unit-теста (`tests/archive.test.ts`: ZIP round-trip;
  TAR с текстом/бинарными вложенными файлами, отказ на `../` и запрет
  перезаписи). `pnpm check` — 489 unit-тестов (29 файлов), `pnpm build` —
  зелёный; существующий Chromium acceptance — 352/352. Новых E2E нет. Версия,
  CHANGELOG и тег не менялись.

- **Шаг 5 (история версий) — сделан.** `src/vfs/history.ts` хранит последние
  10 версий каждого пути в скрытом служебном каталоге
  `C:\.deskweb-versions\_index.json` (base64-байты; корневой `ls` его не
  показывает). `BaseVfs` пишет версию перед перезаписью файла и удалением
  (включая рекурсивное удаление каталога); copy/move также сохраняют
  перезаписываемую цель. `restoreFileVersion` идёт через `writeBinary`, поэтому
  текущая версия остаётся как новая запись. File Manager: кнопка History и
  диалог `.fm-history-*` со списком для выбранного файла или всех последних
  версий (включая удалённые), просмотром текста/изображения и восстановлением;
  EN/RU. 2 unit-теста (`tests/history.test.ts`): retention 10 бинарных версий
  + deletion; restore создаёт overwrite-версию. `pnpm check` — 491 unit-тест
  (30 файлов), `pnpm build` — зелёный; существующий Chromium acceptance —
  352/352. Новых E2E нет. Версия, CHANGELOG и тег не менялись.

- **Шаг 6 (каталоги, прогресс, квоты) — сделан.** `Vfs.copy/move` принимают
  необязательные `VfsTransferOptions` (`signal`, `onProgress`); каталоги
  копируются/переносятся рекурсивно. Дерево собирается отдельно и
  подключается только после успеха: abort/ошибка не оставляют частичную цель.
  Добавлены `VfsTransferProgress`, `E_ABORTED`, `E_QUOTA` и EN/RU-тексты.
  File Manager показывает `.fm-transfer` прогресс с Cancel. `IndexedDbVfs`
  после copy/move ждёт `flush()`; при квоте/ошибке сохранения восстанавливает
  снимок дерева, возвращает `E_QUOTA`/`E_IO`, а существующий persist-error
  warning показывает понятный баннер. 2 unit-теста
  (`tests/directory-transfer.test.ts`): рекурсивные copy/move с progress/abort
  без частичной цели; квота с откатом и `E_QUOTA`. `pnpm check` — 493
  unit-теста (31 файл), `pnpm build` — зелёный; существующий Chromium
  acceptance — 352/352. Новых E2E нет. Версия, CHANGELOG и тег не менялись.

- **Шаг 7 (E2E и релиз 1.2.0) — сделан.** В `scripts/verify-acceptance.mjs`
  добавлен один компактный блок 1.2: версии файла → ZIP-экспорт → импорт →
  восстановление версии → копирование папки → reload. `verify:acceptance` —
  **362 проверки в Chromium и Firefox**. `pnpm check` — 493 unit-теста
  (31 файл), `pnpm build` — успешно; `verify:a11y` — 32 проверки (7 экранов,
  0 axe); `verify:perf` — 7/7 (entry 116.79 kB gzip, total JS 118.94 kB,
  CSS 7.29 kB, boot 485 ms, окна 3/3/4 ms); `verify:offline` — PASS. Версия
  продукта 1.2.0 проставлена в boot/POST, shell, About, i18n, seed, тестах,
  скриптах и актуальной документации; App SDK остался 1.1.0. Обновлены
  CHANGELOG, README, ROADMAP, handoff, HARNESS_PROMPT, `*_SPEC.md` и отчёты
  качества. Создан аннотированный тег `v1.2.0`; ветка и `main` запушены,
  GitHub Pages показывает 1.2.0. Критерий готовности 1.2 выполнен.

## 0.3. Прогресс вехи 1.3 (ветка `release/1.3.0-amber`)

- **Шаг 1 (тёмная тема) — сделан.** `ThemeName` расширен значением `dark`,
  `THEMES.dark` задаёт тёмную палитру (рабочий стол, taskbar, окна, поля,
  текст, ошибки, ссылки, focus-ring, overlay, области canvas/media, баннер
  предупреждений). Нейтральные цвета приложений и WM вынесены в семантические
  CSS-переменные (`--color-text`, `--color-field-bg`, `--color-app-bg`,
  `--color-border`, `--color-focus-ring` и др.): значения `LIGHT_THEME_VARIABLES`
  для Beige/Classic Gray совпадают с прежними, поэтому светлые темы не
  меняются. `THEME_ORDER` — Beige, Classic Gray, Dark; Settings показывает
  `Dark`/`Тёмная`, переключает тему без reload и сохраняет её в профиле через
  существующий `deskweb.settings.v3`; `applySettings` также обновляет
  `meta[name="theme-color"]`. `:root[data-theme="dark"]` включает
  `color-scheme: dark` для нативных контролов. Unit-тест —
  `tests/settings.test.ts` (живое переключение, запись в профиль, чтение после
  reload, fallback неизвестной темы). `pnpm check` — 494 unit-теста (31 файл),
  `pnpm build` — зелёный. Версия, CHANGELOG и тег не менялись; шаг 2 —
  отдельным коммитом.

- **Шаг 2 (звуки и reduced-motion) — сделан.** `src/sound/ui-sounds.ts` —
  `UiSoundService`: короткие WebAudio-сигналы (`open`, `close`, `minimize`,
  `restore`, `notify`) синтезируются осциллятором с короткой огибающей, без
  аудиофайлов и сети. Настройка `sounds` по умолчанию выключена; AudioContext
  создаётся только после жеста пользователя (`pointerdown`/`keydown`) и при
  включённой настройке. Без AudioContext, в suspended-состоянии или при ошибке
  звук молча пропускается. `WindowManager` проигрывает звуки открытия,
  закрытия, сворачивания, восстановления и уведомлений; массовые операции
  (minimize/restore all) подавляют дубли и дают один сигнал. В Settings →
  System добавлены чекбоксы `sounds` и `reducedMotion` с EN/RU-подписями и
  help-текстами; старые профили без этих полей получают `false` через
  `normalizeSettings` без смены ключа настроек. `applySettings` выставляет
  `data-reduced-motion` на `<html>`, а `src/styles/motion.css` включает
  короткую анимацию появления окна (`wm-window-opening`) только при
  `prefers-reduced-motion: no-preference` и полностью отключает
  animation/transition при `prefers-reduced-motion: reduce` и
  `reducedMotion: true`. Unit-тесты: `tests/ui-sounds.test.ts` (тишина до
  enable/жеста, генератор, no-op без AudioContext) и `tests/settings.test.ts`
  (дефолты, нормализация флагов, data-атрибут). `pnpm check` — 496
  unit-тестов (32 файла), `pnpm build` — зелёный; `pnpm verify:perf` — 7/7
  (entry 118.61 kB gzip ≤ 120, total JS 120.76 kB, CSS 7.84 kB, boot 470 ms).
  Версия, CHANGELOG и тег не менялись; шаг 3 — отдельным коммитом.

- **Шаг 3 (touch/mobile) — сделан.** `src/wm/drag.ts` использует Pointer
  Events для мыши, touch и pen: захватывает указатель
  (`setPointerCapture`/`releasePointerCapture`, если API доступен), игнорирует
  события чужих `pointerId` (второй палец не перехватывает drag), обрабатывает
  `pointercancel` и потерю capture, возвращает идемпотентную очистку. В
  `wm.ts` drag/resize игнорируют не-основные указатели и кнопки, а blur окна
  отменяет активный drag. CSS: `touch-action: none` на `.wm-titlebar` и
  `.wm-resize-handle`, базовая hit-area ручки увеличена до 24×24 px
  (36×36 при `(max-width: 768px), (any-pointer: coarse)`), заголовок и кнопки
  окон на мобильном — 36 px / 30 px. Taskbar получил высоту через
  `--wm-taskbar-height` (32 px на десктопе, 44 px на узком/touch-экране),
  `getTaskbarHeight()` в WM измеряет фактическую высоту для working area;
  классы `wm-desktop`, `start-menu`, `wm-toasts` используют ту же переменную.
  На узком вьюпорте (≤ 768 px) новые окна открываются почти на весь рабочий
  стол с отступом 6 px (`MOBILE_BREAKPOINT`/`MOBILE_WINDOW_MARGIN`), кнопки
  taskbar становятся гибкими и icon-only (подписи остаются в `title`/
  `aria-label`), Start menu/контекстные меню получают увеличенные пункты.
  Обработчик `resize` пересчитывает tiled-раскладку и заново ограничивает
  floating/maximized окна в рабочей области. Unit-тесты: `tests/pointer-drag.test.ts`
  (capture, игнор второго указателя, release, идемпотентная очистка) и
  `tests/wm.test.ts` (мобильная геометрия окна и clamp при drag). Ручной
  Chromium smoke на 390×844 с `hasTouch`: taskbar 44 px, titlebar 36 px,
  handle 36 px, окно 378×788 с отступом 6 px; touch-ресайз и touch-drag
  меняют геометрию без ошибок страницы. `pnpm check` — 498 unit-тестов
  (33 файла), `pnpm build` — зелёный; `pnpm verify:perf` — 7/7 (entry
  119.02 kB gzip, total JS 121.17 kB, CSS 8.18 kB, boot 484 ms). Версия,
  CHANGELOG и тег не менялись; шаг 4 — отдельным коммитом.

- **Шаг 4 (видео в Media Viewer) — сделан.** `src/vfs/binary.ts` получил
  `VideoKind`, `detectVideoKind`, `isOggContainer` и `hasOggTheoraVideo`:
  MP4 определяется по `ftyp` в ISO BMFF, WebM — по EBML-заголовку, Ogg-видео —
  по `OggS` + сигнатуре Theora. В `src/apps/media.ts` добавлен режим `video`:
  `<video controls playsinline preload="metadata">` получает Blob URL (MIME
  `video/mp4`, `video/webm`, `video/ogg`), кастомные image/audio-контролы на
  это время скрываются; `dispose`/переключение файла останавливают и очищают
  видео. Обычный `.ogg` остаётся аудио, если в нём нет Theora; `.ogv` с
  Ogg-контейнером пробуется как видео и при неподдерживаемом кодеке показывает
  понятную ошибку `media.videoError` (событие `error` у `<video>`), а не падает.
  Дефолтные ассоциации расширены `mp4`, `webm`, `ogv` → `media`; i18n EN/RU
  дополнен `media.videoAria`, `media.videoError` и списком форматов в
  `media.unsupported`. Unit-тест — `tests/media-video.test.ts` (MP4/WebM/
  Theora-Ogg, сохранение Ogg-аудио аудио, ассоциации). Ручной Chromium smoke:
  WebM, записанный `MediaRecorder`, импортирован через File Manager, открыт из
  него, нативные контролы видимы, `video.play()` идёт, `videoWidth=160`,
  ошибок страницы нет. `pnpm check` — 499 unit-тестов (34 файла), `pnpm build`
  — зелёный; `pnpm verify:perf` — 7/7 (entry 119.51 kB gzip, total JS
  121.66 kB, CSS 8.20 kB, boot 474 ms). Версия, CHANGELOG и тег не менялись;
  шаг 5 — отдельным коммитом.

- **Шаг 5 (напоминания Календаря) — сделан.** `src/apps/calendar-reminders.ts`
  содержит чистые функции напоминаний (`reminderDueAt`, `reminderDueKey`,
  `findDueReminder`, `REMINDER_SNOOZE_MS = 5 мин`, `REMINDER_TOAST_MS`).
  Clock использует существующий секундный тик: событие со временем срабатывает,
  только если его момент попадает в текущую открытую сессию (`openedAt`);
  отложенные/пропущенные события при следующем запуске не воспроизводятся.
  Доставленный ключ `remindedFor` сохраняется в событии и защищает от дублей
  после reload, `snoozeUntil` переживает reload; изменение даты/времени
  события сбрасывает его reminder-состояние. При
  `Notification.permission === "granted"` создаётся системное `Notification`
  (`tag` на событие/время); иначе (или если конструктор бросил ошибку)
  приложение эмитит `NOTIFICATION_EVENT` через `ctx.bus`. В `src/kernel/bus.ts`
  добавлены событие/типы уведомлений; `ToastStack.show` принимает
  `action`/`durationMs`, action-тост получает кнопку «Snooze 5 min»/
  «Отложить на 5 мин» и `pointer-events: auto`; `WindowManager` подписан на
  `NOTIFICATION_EVENT` в `mount`, проверяет payload и снимает подписку в
  `dispose`; публичный `notify()` не изменился. EN/RU-ключи —
  `clock.reminder*`. Unit-тесты — `tests/calendar-reminders.test.ts` (2:
  окно открытой сессии и дедупликация/snooze после reload). Ручной Chromium
  smoke: событие на следующую минуту → toast в нужный момент → клик «Snooze
  5 min» → после reload с укороченным snooze напоминание срабатывает снова →
  следующий reload без дубля, `remindedFor`/`snoozeUntil` корректно
  сохраняются, ошибок страницы нет. `pnpm check` — 501 unit-тест (35 файлов),
  `pnpm build` — зелёный. **`pnpm verify:perf` сейчас красный:** entry
  120.53 kB gzip > 120 kB (total JS 122.67 kB, CSS 8.23 kB); гейт позже
  восстановлен в шаге 7 через code splitting без изменения лимитов. Версия,
  CHANGELOG и тег не менялись; шаг 6 — отдельным коммитом.

- **Шаг 6 (рабочие столы и taskbar) — сделан.** `DesktopRecord.wallpaper?`
  (`src/wm/desktops.ts`) хранит собственный цвет стола; `normalizeDesktopWallpaper`
  и `normalizeDesktops` валидируют его, `serializeLayout`/`parseLayout`
  сохраняют в `deskweb.wm.layout`. WM получил `setDesktopWallpaper(desktopId,
  color | null)` и одноимённый optional-метод в экспериментальном `SystemApi`;
  `applyDesktopWallpaper()` выставляет inline `backgroundColor` активного
  стола (или снимает его для глобальных обоев), синхронизирует
  `meta[name="theme-color"]` и вызывается при switch/restore/reset/смене
  настроек/установке обоев. Переименование столов уже было реализовано в
  Settings и сохранено. В `WindowView` click-фокус игнорирует уже скрытое окно:
  это исправило найденный при smoke баг, когда Settings-кнопка «Switch»
  возвращала активный стол обратно из-за всплывающего click-фокуса. В Settings
  → Desktops у каждой строки появились color-input обоев и кнопка «Use
  global»/«Как у всех»; подписи EN/RU и ARIA. В Settings → Appearance добавлен
  переключатель «Compact taskbar»/«Компактная панель задач» (`compactTaskbar`,
  default false, нормализуется для старых профилей): Taskbar получает класс
  `wm-taskbar-compact`, CSS оставляет только значки и сужает кнопки, высота и
  доступные `title`/`aria-label` сохраняются. Unit-тесты в `tests/wm.test.ts`
  (2): сохранение/применение обоев через save/restore и live-применение
  compact taskbar. Ручной Chromium smoke: включение compact, создание стола
  Studio, установка обоев `#336699`, переключение через Settings, reload —
  активный Studio с `rgb(51, 102, 153)`, compact-класс и настройка сохранены,
  ошибок страницы/консоли нет. `pnpm check` — 503 unit-теста (35 файлов),
  `pnpm build` — зелёный. На этом шаге entry JS был 121.59 kB gzip > 120 kB;
  гейт восстановлен в шаге 7 через code splitting без изменения лимитов.
  Версия, CHANGELOG и тег не менялись; шаг 7 — отдельным релизным коммитом.

- **Шаг 7 (E2E и релиз 1.3.0) — сделан.** В `scripts/verify-acceptance.mjs`
  добавлен один компактный сценарий 1.3 (8 проверок): тёмная тема → touch-
  вьюпорт 390×844 с resize/drag окна (Chromium — реальный touch через CDP,
  Firefox — Pointer Events с `pointerType: "touch"`) → WebM из
  `tests/fixtures/reminder.webm` в Media Viewer с нативными контролами →
  напоминание Календаря (toast + snooze) → создание/переименование стола
  Studio, собственные обои `#336699`, переключение из Settings → reload с
  сохранением темы, имени и обоев. `pnpm verify:acceptance` — 370 проверок в
  Chromium и 370 в Firefox. Перф-бюджет сохранён без изменения лимитов:
  `src/main.ts` загружает `./apps` отдельным chunk до boot через top-level
  `await import("./apps")`; entry JS — 21.26 kB gzip, все JS — 125.72 kB,
  CSS — 8.29 kB, boot → shell 507 ms, открытие Notepad/Paint/Settings —
  4/4/8 ms; `pnpm verify:perf` — 7/7 PASS. Анимация появления окна стала
  opacity-fade и снимает класс после первого проигрывания, поэтому не
  сдвигает геометрию и не повторяется при восстановлении из minimize.
  Финальные гейты: `pnpm check` — 503 unit-теста (35 файлов), `pnpm build` —
  зелёный, `pnpm verify:a11y` — 32 проверки/7 экранов/0 axe-нарушений,
  `pnpm verify:offline` — PASS. Версия продукта поднята до 1.3.0 в
  boot/POST, shell, About, i18n, seed, тестах, скриптах и актуальной
  документации; App SDK остаётся 1.1.0. Обновлены CHANGELOG, README, ROADMAP,
  handoff, HARNESS_PROMPT, `*_SPEC.md`, `docs/PERFORMANCE.md`,
  `docs/ACCESSIBILITY.md`, `docs/CROSS_BROWSER.md` и `docs/ARCHITECTURE.md`.
  Создан аннотированный тег `v1.3.0`; ветка, `main` и тег запушены, GitHub
  Pages показывает 1.3.0. Критерий готовности 1.3 выполнен.

## 0.4. Прогресс вехи 1.4 (ветка `release/1.4.0-amber`)

Service Pack 1, часть 1: скин Windows 3.11. Terminal 2.0 относится к 1.5 и в
этой вехе не реализуется.

- **Шаг 1 (каркас темы win311) — сделан.** `ThemeName` расширен значением
  `win311`, `THEMES.win311` задаёт 16-цветную палитру (`--win311-*`),
  бевелы (`--win311-bevel-*`), системный локальный шрифт (`WIN311_FONT`,
  `--win311-font`, `--font-ui`), фон рабочего стола и токены title bar
  (`--win311-titlebar-*`). `THEME_ORDER` — Beige, Classic Gray, Dark,
  Windows 3.11; `isThemeName` принимает новый id. `src/styles/win311.css`
  применяет токены к рабочему столу, taskbar, меню, окнам, title bar, кнопкам,
  тостам, host-диалогам и PWA-баннерам; шрифты WM/приложений переведены на
  `--font-ui` с прежним fallback `"Courier New", monospace`. `applySettings`
  очищает токены всех тем перед применением новой, поэтому возврат из `win311`
  не оставляет системный шрифт или бевелы. EN/RU-подписи
  `settings.theme.win311` добавлены; выбор сохраняется в существующей схеме
  `deskweb.settings.v3` без изменения версии схемы. `beige`/`classic`/`dark`
  сохраняют значения токенов. Unit-тест в `tests/settings.test.ts` проверяет
  живое переключение, токены, запись в профиль, чтение после reload и очистку
  при возврате к Classic Gray. Версия, CHANGELOG и тег не менялись; шаг 2 не
  начат.

- **Шаг 2 (окна и системный хром win311) — сделан.** Новый
  `src/wm/windowmenu.ts` — общий keyboard-accessible popup `WindowMenu`
  (`role="menu"`, `role="menuitem"`, `aria-expanded`, `aria-label`, disabled
  items): стрелки/Home/End/Enter/Space, Escape возвращает фокус на триггер,
  клик вне закрывает, позиция ограничивается вьюпортом и z-index 80 держит меню
  поверх окон. В `WindowView` иконка title bar стала кнопкой системного меню
  (`.wm-system-button`, `data-window-menu-trigger="system"`), под title bar
  добавлена строка меню `.wm-menubar[role="menubar"]` с пунктами System и
  Window; она показывается только в `win311`. `WindowManager` строит пункты из
  живого состояния: системное меню — Restore/Minimize/Maximize/Close/Next,
  меню Window — Next window/Minimize all/Restore all/Tile-Float windows/Close;
  все пункты вызывают реальные методы WM, недоступные действия disabled.
  `Next` переключает на верхнее видимое окно активного стола, Alt+Space
  открывает системное меню текущего окна. `wm-resize-handle` получил класс
  `wm-sizebox` и grip, resize-механизм не менялся. `src/styles/win311.css`
  оформил title bar, системную кнопку, menu bar, dropdown, Size box, кнопки,
  host/app-диалоги с синими title-полосами, поля, toasts, контекстные меню,
  WebKit/Firefox scrollbars; базовые стили и `a11y.css` добавляют focus-ring
  внутрь title bar/меню и touch-размеры. EN/RU-ключи `wm.menu.*`,
  `wm.menubar.aria`, `wm.menu.system.aria`, `wm.menu.window.aria` добавлены;
  live-language обновляет подписи и закрывает открытое меню. Unit-тесты в
  `tests/wm.test.ts` (2): реальные действия системного меню и клавиатурная
  навигация/Window menu/fallback фокуса/защита titlebar drag. `pnpm check` —
  506 unit-тестов (35 файлов), `pnpm build` — зелёный; Chromium smoke
  подтвердил win311-хром, Maximize/Restore, Next, диалог и отсутствие ошибок
  страницы. Версия, CHANGELOG и тег не менялись; шаг 3 не начат.

- **Шаг 3 (пиксельные SVG-иконки) — сделан.** Новый `src/ui/app-icons.ts`
  содержит 16-цветный набор из 16×16 пиксельных иконок (12 встроенных appId +
  3 иконки групп Program Manager) в виде упорядоченных `<rect>`; рендер —
  inline SVG без сети, шрифтов и картинок, размеры 16/32,
  `shape-rendering="crispEdges"`, `aria-hidden="true"`,
  `focusable="false"`. `createAppIconElement`/`createPixelIconElement`
  используют карту `appId → icon`, а при отсутствии записи возвращают прежний
  эмодзи-fallback. Иконки подключены в desktop (32 px), Start menu (16 px,
  `start-menu-item-icon` + `start-menu-label`), taskbar pinned/window (16 px) и
  title bar; для внешних приложений эмодзи сохраняется. Тексты пунктов Start
  menu и `textContent` кнопок не изменились. Unit-тест в `tests/wm.test.ts`
  проверяет наличие SVG у всех `PINNABLE_APP_IDS`, использование в четырёх
  местах chrome, `aria-hidden` и emoji-fallback для внешнего app.
  `pnpm check` — 507 unit-тестов (35 файлов), `pnpm build` — зелёный;
  Chromium smoke подтвердил иконки в desktop/Start/taskbar/title и отсутствие
  ошибок. Версия, CHANGELOG и тег не менялись; шаг 4 не начат.

- **Шаг 4 (ярлыки рабочего стола) — сделан.** Новый `src/wm/shortcuts.ts`
  хранит ярлыки в профильном ключе `deskweb.desktop.shortcuts`
  (`{version:1, shortcuts:[...]}`), валидирует id/kind/target/label/column/row,
  отбрасывает повреждённые записи и поддерживает уникальные имена `(2)`, `(3)`.
  `src/wm/shortcut-dialog.ts` — модальная форма создания ярлыка приложения или
  файла (`role="dialog"`, `aria-modal`, focus trap, Escape/backdrop, возврат
  фокуса, EN/RU). `Desktop` получил сетку 96×80 (колонка 0 занята прежними
  шестью иконками), создание из Start menu (новый пункт контекстного меню),
  File Manager (пункт `Create desktop shortcut` для файла через
  экспериментальный `SystemApi.createDesktopShortcut`) и контекстного меню
  рабочего стола (`New shortcut...`, `Arrange icons`). Ярлык запускается
  двойным кликом, Enter/Space; файл открывается по ассоциации через
  `resolveFileApp`. Поддержаны контекстное меню ярлыка (Open/Rename/Delete),
  inline-переименование по F2, удаление Delete, перетаскивание Pointer Events
  с привязкой к свободной ячейке, авто-перекладка при resize, ARIA-подписи и
  focus-visible. Прежние desktop-иконки не удалены. Старые тесты и селекторы
  сохранены; 2 новых unit-теста (WM-интеграция + `tests/desktop-shortcuts.test.ts`)
  покрывают создание app/file, per-profile изоляцию, reload, запуск по
  ассоциации и очистку повреждённых данных. `pnpm check` — 510 unit-тестов
  (36 файлов), `pnpm build` — зелёный; Chromium smoke подтвердил создание,
  диалог, drag, reload и открытие `README.TXT - Notepad`. Версия, CHANGELOG и
  тег не менялись; шаг 5 не начат.

- **Шаг 5 (Program Manager) — сделан.** Новый `src/wm/program-manager.ts` —
  overlay-оболочка под обычными окнами WM: визуальный title bar, группы
  `Main` (fm, terminal, settings, about, search, recycle, taskmgr),
  `Accessories` (notepad, paint, media, clock) и `Games` (calc — единственное
  подходящее встроенное приложение, новых игр не добавляли), группа открывается
  двойным кликом или Enter/Space, закрывается кнопкой X/Escape. В группе — кнопки
  приложений с пиксельными иконками, запуск двойным кликом/Enter/Space,
  `aria-label`, focus-visible, стрелки между группами. Свёрнутые окна активного
  стола показываются иконками внизу `.pm-minimized-app` (клик/Enter
  восстанавливает окно). Настройка `programManager` (boolean, default false,
  нормализуется в существующей схеме v3) добавлена в Settings → раздел
  `Windows 3.11` (`.settings-program-manager-toggle`); при включении
  `#wm.wm-program-manager` скрывает taskbar и старые иконки/ярлыки, `getWorkArea`
  перестаёт вычитать taskbar, окна пересчитываются (maximized/tiled/clamp),
  Start menu недоступно. Режим переживает reload; свёрнутые окна
  восстанавливаются из layout и снова показываются иконками внизу. Возврат в
  обычный режим — снятием чекбокса в Settings. `tests/wm.test.ts` (1) и
  `tests/settings.test.ts` (1) покрывают режим, группы, запуск, minimize/restore,
  скрытие taskbar, work area и дефолт/нормализацию флага. `pnpm check` — 512
  unit-тестов (36 файлов), `pnpm build` — зелёный; Chromium smoke подтвердил
  включение, группы, запуск Notepad, свёрнутую иконку внизу, reload и
  восстановление без ошибок. Версия, CHANGELOG и тег не менялись; шаг 6 не
  начат.

- **Шаг 6 (интеграция и доступность) — сделан.** Общий `ContextMenu`
  (`src/wm/contextmenu.ts`) стал keyboard-accessible: при открытии фокус уходит
  на первый enabled-пункт, работают ArrowUp/Down, Home/End, Enter/Space, Tab и
  Escape с возвратом фокуса; после действия фокус возвращается на прежний
  элемент (если он ещё доступен) или на переданный fallback; меню получило
  `aria-label` и очищает DOM при закрытии. WM передаёт локализованные имена
  (`wm.menu.taskbar.aria`, `desktop.menu.aria`, `desktop.shortcut.menu.aria`,
  `start.itemMenu.aria`) и fallback на Start/taskbar; live-language закрывает
  открытое контекстное меню, чтобы не оставлять старые подписи. Модальный
  диалог ярлыка уже имеет focus trap/Escape/aria-modal и live-language;
  Program Manager использует ARIA-группы, клавиатурный запуск, `aria-expanded`
  и сохраняет фокус при перерисовке. Settings → Windows 3.11 содержит
  `Program Manager`; все новые строки EN/RU проходят parity-тест. Схема
  настроек осталась v3 (`programManager` — boolean со значением по умолчанию
  false; старые записи нормализуются без отдельной миграции). Новых анимаций
  не добавлено; общий `motion.css` отключает animation/transition при
  `prefers-reduced-motion: reduce` и `reducedMotion: true`. Добавлены 2
  unit-теста в `tests/wm.test.ts` (контекстное меню и focus trap/локализация
  диалога ярлыка). `pnpm check` — 514 unit-тестов (36 файлов), `pnpm build` —
  зелёный; `pnpm verify:a11y` — 32 проверки, 7 экранов, 0 axe-нарушений.
  Версия, CHANGELOG и тег не менялись; шаг 7 не начат.

- **Шаг 7 (E2E и релиз 1.4.0) — сделан.** В `scripts/verify-acceptance.mjs`
  добавлен один компактный сценарий 1.4 (10 проверок): живое включение
  `win311` → создание ярлыка Notepad из Start menu и открытие его двойным
  кликом → Program Manager (taskbar скрыт, группы Main/Accessories/Games) →
  запуск Notepad из группы → сворачивание в иконку внизу и восстановление
  кликом → повторное сворачивание → reload с сохранением темы, режима, ярлыка
  и иконки → восстановление приложения после reload. `verify:acceptance` —
  **380 проверок в Chromium и 380 в Firefox**. `pnpm check` — 514 unit-тестов
  (36 файлов), `pnpm build` — зелёный, `verify:a11y` — 32 проверки/7 экранов/
  0 axe, `verify:perf` — 7/7 (entry 30.90 kB gzip, total JS 137.21 kB, CSS
  10.74 kB, boot 513 ms, окна 4/4/7 ms), `verify:offline` — PASS. Версия
  1.4.0 проставлена в boot/POST, shell, About, i18n, seed, тестах, скриптах и
  актуальной документации; App SDK 1.1.0 и схема настроек v3 без изменений
  (поле `programManager` имеет безопасный default false). Обновлены README,
  CHANGELOG («Service Pack 1, part 1»), ROADMAP, handoff, HARNESS_PROMPT,
  `*_SPEC.md`, docs/PERFORMANCE, docs/CROSS_BROWSER, docs/ACCESSIBILITY,
  docs/ARCHITECTURE, docs/APP_SDK. Создан аннотированный тег `v1.4.0`; ветка,
  `main` и тег запушены, GitHub Pages показывает 1.4.0. Критерий готовности
  1.4 выполнен; Terminal 2.0 (1.5) не начат.

## 0.5. Прогресс вехи 1.5 (ветка `release/1.5.0-amber`)

Terminal 2.0 — Service Pack 1, часть 2. Скин Windows 3.11 и прочие функции
1.4 не трогаются. Тестовая политика — минимальная: 1–2 unit-теста на шаг,
один компактный E2E — только в шаге 7.

- **Шаг 1 (реестр команд и метаданные) — сделан.** `src/shell/commands/registry.ts`
  — `CommandMetadata`/`CommandDefinition` (`name`, `aliases`, `summary`,
  `usage`, `category`, `permissions`, `completion`), `CommandCatalog` и
  `CommandRegistry` (валидация имён/дублей, `get`/`resolveName`/`isAlias`,
  `names`/`aliasNames`/`completionNames`, `groups` по категориям).
  `src/shell/commands/catalog.ts` — единственный источник метаданных всех
  встроенных команд; `index.ts` связывает метаданные с обработчиками
  (`commands`), сохраняет старые экспорты `commands`/`getCommand`/
  `getCommandNames` и добавляет `getCommandDefinition`/`commandRegistry`.
  `help` группирует команды по категориям, `help <cmd>` печатает usage,
  категорию, алиасы и права; `which` добавлен как потребитель реестра
  (`which <cmd...>`, алиасы реестра и пользователя); `writeUsage` берёт текст
  из `usage` метаданных; Tab-дополнение берёт имена/алиасы из реестра, а вид
  аргумента — из `completion` (`path` по умолчанию, `directory`, `command`,
  `none`, `options` для слов на `-`). `Shell` проверяет объявленные
  `permissions` перед вызовом обработчика в одиночной команде и в каждом звене
  пайпа через `ShellOptions.permissionCheck` (по умолчанию всё запрещено;
  сейчас ни одна команда не объявляет прав — `network` подключится в шаге 5);
  отказ печатает `src/shell/permissions.ts`. 2 unit-теста
  (`tests/command-registry.test.ts`): `pnpm check` — 516 unit-тестов (37 файлов),
  `pnpm build` — зелёный. Версия, CHANGELOG и тег не менялись; шаг 2 не начат.

- **Шаг 2 (локальные файловые утилиты) — сделан.** `src/shell/commands/text-io.ts`
  — чтение файлового аргумента или piped `stdin`, `splitLines` (CRLF/CR → LF),
  `parseLineCount`, лимиты: входной файл 1 MiB, вывод 1000 строк / 64 KiB с
  уведомлением `... output truncated` (`BoundedOutput`). Новые команды
  (`src/shell/commands/`): `head`/`tail` (`-n lines`, по умолчанию 10), `wc`
  (строки/слова/байты), `grep` (`-i`, `-n`, литеральная подстрока, код 1 без
  совпадений), `sort` (`-r`, регистронезависимо), `fc` (построчное сравнение,
  DOS-блоки `*****`, код 1 при различиях), `zip` (`collectVfsArchive` +
  `createZip`, авто-суффикс `.zip`, `adding:`, лимит файлов, дубли) и `unzip`
  (`importArchiveToVfs`: preflight без перезаписи, откат). Archive-код 1.2
  переиспользован без дублирования; VFS-ошибки — через `writeVfsError`.
  Метаданные добавлены в `catalog.ts` (категории «Files» и «Text and data»,
  `completion.options` для Tab). 2 unit-теста (`tests/file-utils.test.ts`):
  `pnpm check` — 518 unit-тестов (38 файлов), `pnpm build` — зелёный. Версия,
  CHANGELOG и тег не менялись; шаг 3 не начат.

- **Шаг 3 (системные утилиты) — сделан.** `WindowManager.getSystemApi()`
  (`src/wm/wm.ts`) отдаёт тот же `SystemApi`, что приложения получают через
  `AppContext.system`; `main.ts` после `wm.mount()` задаёт
  `context.shell.context.system`, Terminal передаёт `ctx.system` в свой `Shell`
  (в `ShellContext`/`ShellOptions` поле `system?` опционально). Новые команды
  (`src/shell/commands/`, категория «System»): `tasklist`/`ps` (окна из
  `SystemApi.listWindows()`), `taskkill <id|app>...` (`closeWindow`, все окна
  приложения по app id), `start`/`open` (приложение → `APP_OPEN_EVENT`, файл →
  `FILE_OPEN_EVENT` с ассоциацией, каталог → `fm`), `df` (обход VFS: файлы,
  папки, байты, лимит `MAX_NODES`), `mem` (`performance.memory`, если есть),
  `systeminfo` (версия, платформа, user agent, язык, ядра, экран, часовой пояс),
  `shutdown` (`POWER_OFF_EVENT`), `reboot` (`RELOAD_REQUEST_EVENT`). Без
  SystemApi системные команды печатают `System services are unavailable.`
  2 unit-теста (`tests/system-commands.test.ts`): `pnpm check` — 520 unit-тестов
  (39 файлов), `pnpm build` — зелёный. Версия, CHANGELOG и тег не менялись;
  шаг 4 не начат.

- **Шаг 4 (`.bat`-скрипты и фоновые задачи) — сделан.** `src/shell/batch.ts` —
  интерпретатор `.bat`/`.cmd`: `rem`/`::`, метки, `@`-префикс, `echo on|off`,
  `set` и прочие команды через обычный shell, `%VAR%` (неопределённые → пусто),
  `%1..%9`, `%ERRORLEVEL%`, `if [not] exist|errorlevel|a==b`, `for %%x in (...) do`,
  `goto`/`:eof`, `call <file.bat>`/`call :label`, `exit /b [code]`, `exit`; лимиты
  `MAX_BATCH_STEPS = 1000` и `MAX_BATCH_DEPTH = 8`. `src/shell/tasks.ts` —
  `BackgroundTasks` на shell (`start /b <command...>` → `task-N`, статусы
  running/completed/failed/stopped, лимиты 8 активных / 32 хранимых);
  `tasklist` показывает секцию `Background tasks`, `taskkill task-N` отменяет
  `AbortSignal` (`ShellContext.signal`, `src/shell/abort.ts`). Команды `call`
  (алиас `batch`) и `sleep <seconds>` (отменяемый, 0–300) добавлены в категорию
  «Scripts and background tasks»; `start` получил `/b`. `Shell.executeScriptLine`
  и `ShellRuntime` позволяют batch-строке использовать всю грамматику shell без
  истории. 2 unit-теста (`tests/batch.test.ts`): `pnpm check` — 522 unit-теста
  (40 файлов), `pnpm build` — зелёный. Версия, CHANGELOG и тег не менялись;
  шаг 5 не начат.

- **Шаг 5 (сеть и `ping`) — сделан.** `allowTerminalNetwork` (boolean, default
  false) в `deskweb.settings.v3` (схема не менялась) + чекбокс
  `.settings-network-toggle` в Settings → System с EN/RU-подписями
  (`settings.allowTerminalNetwork*`, `settings.status.network*`).
  `isCommandPermissionGranted()` в `src/shell/permissions.ts` читает настройку
  при каждой проверке и передан как `permissionCheck` в `boot.ts` и
  `apps/terminal.ts`; без настройки `network`-команда отклоняется до вызова
  обработчика (`Access denied: ping requires network access…`, `fetch` не
  вызывается). `ping [-c count] [-w timeout_ms] <host|url>` (`permissions:
  ["network"]`, категория «Network») — HTTP-проба через `fetch` (GET,
  `no-store`, `mode: cors`, `redirect: follow`): только http/https, `-c` 1..10
  (default 4), `-w` 100..30000 мс (default 5000), интервал 1000 мс; вывод
  `HTTP ping, not ICMP: <url>`, ответы/таймауты/ошибки CORS-или-сети, статистика
  Sent/Received/Lost и min/max/avg; код 0 при хотя бы одном ответе. ICMP и
  сокеты не используются; `AbortSignal` останавливает серию. 2 unit-теста
  (`tests/ping.test.ts`): `pnpm check` — 524 unit-теста (41 файл), `pnpm build`
  — зелёный. Версия, CHANGELOG и тег не менялись; шаг 6 не начат.

- **Шаг 6 (помощь, локализация и документация) — сделан.** `help` — все 49
  команд по 7 категориям, `help <cmd>` — usage/категория/алиасы/права,
  `which` показывает алиасы `open`/`ps`/`batch`; Tab-дополнение — имена,
  алиасы, опции `-n`/`-i`/`-r`/`-c`/`-w`/`/b` и команды в аргументах
  `help`/`which`. EN/RU-подписи настройки сети проверены `tests/i18n.test.ts`.
  Обновлены `SHELL_SPEC.md` (раздел «Актуализация 1.5 (Terminal 2.0)», §12),
  `README.md` (Terminal 2.0, batch/фон, opt-in сеть), `docs/ARCHITECTURE.md`
  (раздел «Shell 2.0 (1.5)», `allowTerminalNetwork`). Новых unit-тестов нет
  (помощь/дополнение покрыты тестами шага 1); `pnpm check` — 524 unit-теста
  (41 файл), `pnpm build` — зелёный. Версия, CHANGELOG и тег не менялись;
  шаг 7 (E2E и релиз) не начат.

- **Шаг 7 (E2E и релиз 1.5.0) — сделан.** В `scripts/verify-acceptance.mjs`
  добавлен один компактный сценарий 1.5 (25 проверок): `start notepad` →
  создание через Notepad UI файла `C:\PACK.BAT` (`@echo off`, `set`,
  `if "%WHO%"=="amber"`, `if not exist`, `for %%i in (one,two) do`, `exit /b 0`)
  → reload → `help` (категории Terminal 2.0), `help ping` (права `network`),
  `which ps batch open` → `type PACK.BAT` → `call PACK.BAT` (`pack-ok`,
  `no-nope`, `item=one/two`) → `start /b sleep 60` → `tasklist` (`task-1`,
  `running`) → `taskkill task-1` → `tasklist` без задачи → `ping -c 1
  example.com` отклонён с подсказкой → `allowTerminalNetwork` не включена →
  reload → `.bat` снова выполняется, `ping` снова отклонён. `pnpm
  verify:acceptance` — **405 проверок в Chromium и 405 в Firefox**; `pnpm
  check` — 524 unit-теста (41 файл); `pnpm build` — зелёный; `pnpm verify:a11y`
  — 32 проверки/7 экранов/0 axe; `pnpm verify:perf` — 7/7 (entry 30.90 kB
  gzip, total JS 146.35 kB gzip, CSS 10.74 kB gzip, boot 501 ms, окна
  3/4/6 ms); `pnpm verify:offline` — PASS. Версия 1.5.0 проставлена в коде,
  тестах, скриптах и документации; README, CHANGELOG («Service Pack 1,
  part 2»), ROADMAP, handoff, About, HARNESS_PROMPT, `*_SPEC.md`,
  docs/PERFORMANCE, docs/CROSS_BROWSER, docs/ACCESSIBILITY,
  docs/ARCHITECTURE обновлены. App SDK 1.1.0 и схема настроек v3 сохранены
  (`allowTerminalNetwork` — boolean, default false). Создан аннотированный тег
  `v1.5.0`; ветка, `main` и тег запушены, GitHub Pages проверен на 1.5.0.
  1.5.0 завершает Service Pack 1.

## 1. Суть проекта

DeskWeb — локальное ретро-«ОС» в браузере: BIOS-загрузка, DOS-shell,
оконный менеджер в стиле Windows, виртуальная файловая система, набор
приложений и устанавливаемое PWA. Бэкенда и сети нет: всё работает в браузере
на VFS (манифест в IndexedDB, байты в OPFS или IndexedDB, с fallback на
память).

- Репозиторий: `D:\ProgramFiles\ProjectDir\LLMProjectDir\deskweb-os\deskweb`
- Текущая ветка: `release/1.5.0-amber` (от тега `v1.4.0`); 1.5.0 «Amber» —
  Service Pack 1, часть 2 — выпущена (завершает SP1); все 7 шагов вехи 1.5
  выполнены; шаги и тестовая политика — в `docs/ROADMAP.md`. Следующая веха —
  1.6 «Витрина приложений».
- Последний релиз: тег `v1.5.0` (предыдущий — `v1.4.0`)
- Версия: `1.5.0`; кодовое имя: `«Amber»`; App SDK 1.1.0 (additive к v1)
- Ветка `main`: релиз 1.5.0 + GitHub Pages деплой + актуальный ROADMAP;
- Remote: `origin` = `https://github.com/Akido22/deskweb.git`; ветки и теги
  запушены. Демо: `https://akido22.github.io/deskweb/` (GitHub Pages,
  `.github/workflows/pages.yml`, `DESKWEB_BASE=/deskweb/`). PR-процесс пока не
  использовался.

## 2. Быстрый старт и проверки

```powershell
cd D:\ProgramFiles\ProjectDir\LLMProjectDir\deskweb-os\deskweb
pnpm install
pnpm dev
```

Открыть `http://localhost:5173/`.

Проверки:

```powershell
pnpm check              # lint + format:check + typecheck + unit
pnpm build
pnpm verify:acceptance  # Chromium по умолчанию
DESKWEB_BROWSER=firefox pnpm verify:acceptance
pnpm verify:a11y
pnpm verify:perf
pnpm verify:offline
```

Результат релиза 1.1.0: **482 unit-теста (26 файлов)**; `pnpm check` и
`pnpm build` зелёные; **352 acceptance-проверки** в Chromium и столько же в
Firefox; 32 a11y-проверки (7 экранов, 0 axe-нарушений); 7 perf-проверок в
бюджете (entry 106.5 kB gzip, total JS 108.6 kB, boot 481 ms); offline/PWA
проходит. GitHub Pages задеплоен и показывает строку версии 1.1.0. Браузерные скрипты выбирают движок через `DESKWEB_BROWSER`
(`chromium`/`firefox`); для Chromium можно задать `CHROME_PATH`, для Firefox
используется Playwright-сборка (или `FIREFOX_PATH`).

Результат релиза 1.2.0: `pnpm check` — **493 unit-теста (31 файл)**,
`pnpm build` — зелёный; **362 acceptance-проверки** в Chromium и столько же
в Firefox; 32 a11y-проверки (7 экранов, 0 axe); 7 perf-проверок в бюджете
(entry 116.79 kB gzip, total JS 118.94 kB, CSS 7.29 kB, boot 485 ms,
окна 3/3/4 ms); offline/PWA — PASS. GitHub Pages показывает 1.2.0.

Результат релиза 1.3.0: `pnpm check` — **503 unit-теста (35 файлов)**,
`pnpm build` — зелёный; **370 acceptance-проверок** в Chromium и 370 в
Firefox; 32 a11y-проверки (7 экранов, 0 axe); 7 perf-проверок в бюджете
(entry 21.26 kB gzip после code splitting, total JS 125.72 kB, CSS 8.29 kB,
boot → shell 507 ms, окна 4/4/8 ms); offline/PWA — PASS. GitHub Pages
показывает 1.3.0.

Результат релиза 1.4.0: `pnpm check` — **514 unit-тестов (36 файлов)**,
`pnpm build` — зелёный; **380 acceptance-проверок** в Chromium и 380 в
Firefox; 32 a11y-проверки (7 экранов, 0 axe); 7 perf-проверок в бюджете
(entry 30.90 kB gzip, total JS 137.21 kB, CSS 10.74 kB, boot → shell 513 ms,
окна 4/4/7 ms); offline/PWA — PASS. GitHub Pages показывает 1.4.0.

Результат релиза 1.5.0: `pnpm check` — **524 unit-теста (41 файл)**,
`pnpm build` — зелёный; **405 acceptance-проверок** в Chromium и 405 в Firefox;
32 a11y-проверки (7 экранов, 0 axe); 7 perf-проверок в бюджете (entry
30.90 kB gzip, total JS 146.35 kB, CSS 10.74 kB, boot → shell 501 ms, окна
3/4/6 ms); offline/PWA — PASS. GitHub Pages показывает 1.5.0.

Production/PWA:

```powershell
pnpm build
pnpm preview
```

Открыть `http://localhost:4173/`. В DevTools → Application проверяется
service worker; offline-режим после первой загрузки поддерживается.

## 3. Что уже реализовано

Пользовательский путь: boot → DOS-shell → `win` → GUI.

- BIOS/POST: 6 стадий, skip любой клавишей, `Press ENTER to continue...`,
  строка `BIOS Version : 0.5.3`, CPU/RAM из `navigator`, чистый ASCII-логотип.
- VFS: DOS-пути, регистронезависимость, seed-дерево, JSON export/import,
  лимиты: имя 64 символа, глубина 16, 1000 узлов; размер файла не ограничен.
  Снапшоты версионированы, есть реестр миграций для будущих версий схемы.
  Файлы хранятся как байты (`Uint8Array`), снапшот v3 — JSON с
  `format: "deskweb.vfs"` и `encoding: "base64"`.
  `MemoryVfs` и `IndexedDbVfs` (БД `deskweb` v3: manifest v3 в store
  `fs`/`root`, store `backups` для копий миграции, байты — OPFS
  `deskweb/vfs-<scope>` через `OpfsBlobStore` при поддержке, иначе store
  `blobs` через `IndexedDbBlobStore`; маркер `blobStore` в манифесте;
  debounce 200 мс).
- File System Access: смонтированная реальная папка не подменяет VFS-пути.
  `host-folder.ts` хранит handle в профильной БД `<vfs-db>-host`; File Manager
  показывает путь, режим, запрашивает доступ и читает/листит реальную папку, а
  в read-write копирует в неё новые файлы. Без `showDirectoryPicker` панель
  остаётся disabled с объяснением.
- Shell: `;`, `&&`, `|`, `>`, кавычки, история (100 записей), Tab-дополнение,
  `help`, `cls`, `ver`, `about`, `exit`, `dir`, `cd`, `mkdir`, `type`, `echo`,
  `del`, `copy`, `move`, `run`, `win`, `exportfs`, `importfs`, `ren`, `tree`,
  `more`, `find`, `date`, `time`, `set`, `alias`, `unalias`, `history`.
  Пользовательские переменные и алиасы сохраняются между сессиями; `del`
  перемещает файлы в корзину, а не удаляет навсегда.
- WM: desktop, taskbar, Start menu, drag/resize, focus/z-order,
  minimize/maximize/restore, floating/tiled, layout persistence, snapping,
  taskbar context menu, minimize-all, toasts, window switcher, live-поиск в
  Start menu, закрепление приложений на taskbar (ПКМ по пункту Start menu).
- Приложения (12): `terminal`, `notepad`, `calc`, `fm`, `paint`, `media`,
  `about`, `settings`, `taskmgr`, `clock`, `recycle`, `search`.
- Settings: темы Beige/Classic Gray/Dark, обои, акцент, стартовый режим DOS/GUI,
  12/24-часовой формат, звуки интерфейса (по умолчанию выкл.), reduced-motion,
  живое переключение языка EN/RU, сброс VFS/раскладки, VFS backup/restore,
  file associations. Схема настроек — v3 с миграциями v2/v1.
- PWA: manifest, иконки, service worker в prompt-режиме, баннер обновления
  Reload/Later, offline-ready уведомление, install prompt в Settings.
- Качество: ESLint flat config, Prettier, CI workflow (браузерные проверки в
  Chromium), unit-тесты, Playwright-проверки, доступность (ARIA,
  focus-visible, клавиатура), EN/RU.
- Version 0.11.0 обновлена в `package.json`, `index.html`, BIOS/`ver`,
  About, Terminal, i18n, seed README, тестах и verification-скриптах.
- README со скриншотами и команда `pnpm screenshots` для их пересъёмки.
- `CHANGELOG.md`: отдельные записи 0.11.0 (2026-12-23), 0.10.0, 0.9.1, 0.9.0
  (2026-12-22) и 0.8.0.
- 0.10: live-язык, поиск/pin в Start menu, сохранение shell env/aliases, recycle
  для `del`, file associations/Open With, импорт файлов с хоста, миграции
  settings/VFS.
- 0.10.x (в ветке 0.11): Notepad спрашивает подтверждение при открытии другого
  файла поверх dirty-документа (Open, Recent, `onArgs`); ошибки VFS/shell
  локализованы через `t()` (EN/RU), имена файлов остаются как есть.
- 0.11, шаг 1: в `AppContext` добавлены `storage`, `settings`, `dialogs`, `bus`
  (`src/kernel/services.ts`). Storage неймспейсится (`deskweb.app.<id>.` или
  `AppDefinition.storageNamespace`); Notepad recent переведён на `ctx.storage`,
  Settings и Clock — на `ctx.settings`, taskmgr и File Manager — на `ctx.bus`.
  `dialogs` (confirm/alert/prompt) реализован и покрыт тестами, но встроенные
  приложения пока используют собственные панели подтверждения.
- 0.11, шаг 2: публичный SDK `src/sdk/` (`defineApp`, `registerExternalApp`,
  `installExternalApps`, host-очередь `window.DeskWeb.registerApp`), шаблон
  `examples/hello-sdk-app.ts` и `docs/APP_SDK.md`. Встроенная регистрация
  переименована в `registerBuiltinApps` (алиас `registerApps` оставлен для
  тестов); внешние приложения устанавливаются после неё, попадают в Start
  menu и доступны через shell `run <appId>`.
- 0.11, шаг 3: бинарный VFS (схема v2). `readBinary`/`readBlob`/`writeBinary`
  в `Vfs`; IndexedDB blob-store; миграция v1 → v2 (data-URL PNG становится
  бинарным PNG); лимит 1 МиБ снят. Paint и File Manager работают с бинарными
  файлами и Blob URL, импорт с хоста пишет байты.
- 0.11, шаг 4: i18n-неймспейсы. Словари разбиты на `src/i18n/namespaces/*`
  (core, shell и по одному на приложение) и сливаются в `src/i18n/index.ts`;
  плоские ключи, `t()`, fallback EN и живое переключение языка сохранены.
- 0.11, шаг 5: внешние приложения интегрированы с File Manager. Open With
  строит список из реестра (внешние доступны), а `registerKnownAppIds`
  расширяет допустимые id для file associations и pin на taskbar.
- Критерий готовности 0.11 покрыт в `verify:acceptance`: внешний app пишет
  бинарный `C:\SDK.BIN`, файл открывается из File Manager в этом же app и
  переживает перезагрузку страницы.
- 0.12: профили (`src/profiles/store.ts`) — реестр `deskweb.profiles.v1`,
  активный `deskweb.profile.active.v1`; профиль Default сохраняет старые ключи
  и БД `deskweb`, остальные получают префикс `deskweb.profile.<id>.` и БД
  `deskweb-profile-<id>`. Переключение профиля сохраняет layout/VFS и
  перезагружает страницу.
- 0.12: настройки — схема v3 (`deskweb.settings.v3`, миграция v2/v1), поле
  `restoreSession` (по умолчанию true), переключатель в Settings.
- 0.12: рабочие столы и сессия — раскладка WM v2 (`desktopId`, `args`,
  `desktops`, `activeDesktopId`), `src/wm/desktops.ts`; окна принадлежат
  столу, переключение из taskbar/Start menu/`Ctrl+Alt+←/→`/`Ctrl+Alt+1–9`,
  создание/переименование/удаление в Settings.
- 0.12: глобальный поиск `search` (VFS, команды shell, приложения); выбор
  файла/приложения — через bus, выбор команды подставляет её в Terminal.
- 0.12: общий файловый буфер `src/kernel/file-clipboard.ts` (FM + shell
  `clip`/`paste`), drag-and-drop `src/kernel/file-drag.ts` из FM в
  Notepad/Paint.
- 0.12: host-диалоги `ctx.dialogs.openFile/saveFile` с обзором VFS;
  Notepad/Paint используют их для Open/Save As, File Manager — для
  подтверждения удаления. Старые классы `.notepad-dialog-*`/`.paint-dialog-*`
  сохранены через `classPrefix`.
- Критерий 0.12 покрыт в `verify:acceptance` (блок 0.12 workspace): поиск,
  восстановление сессии, второй профиль, drag-and-drop, виртуальные столы.
- 0.13, шаг 1: Notepad получил вкладки (`.notepad-tabs` / `.notepad-tab`):
  каждая вкладка хранит содержимое, dirty-состояние и собственные undo/redo
  (`.notepad-undo`/`.notepad-redo`, Ctrl+Z/Ctrl+Y); New/Open/Recent/`onArgs`
  открывают новую вкладку (первый файл в чистом окне занимает стартовую
  вкладку), закрытие dirty-вкладки спрашивает подтверждение, заголовок окна —
  `ИМЯ - Notepad` для файловых вкладок. Стартовая вкладка без файла сохраняет
  заголовок `Notepad`, чтобы не ломать старые ожидания.
- 0.13, шаг 2: собственный Markdown-рендер `src/apps/markdown.ts` (DOM без
  `innerHTML`, экранирование пользовательского HTML, безопасные ссылки) и
  переключатель Source/Preview (`.notepad-view-source`/`.notepad-view-preview`,
  `.notepad-preview`) для `.md`/`.markdown`; рендер идёт только на чтение.
  Дефолтные ассоциации: `md`/`markdown` → `notepad`.
- 0.13, шаг 3: Notepad «Find in Files» (`.notepad-find-in-files`,
  `.notepad-fif`): запрос, область текущая папка/корень VFS, результаты
  `path:line: snippet` (`.notepad-fif-result`), лимит 200 совпадений, отмена,
  пропуск бинарных по расширению и NUL-байту; клик открывает файл во вкладке
  и выделяет строку. Ctrl+Shift+F открывает панель.
- 0.13, шаг 4: Paint переведён на модель слоёв (`PaintLayer[]` с bitmap
  `Uint8ClampedArray`, visible/opacity/name, порядок снизу вверх). Рисование
  идёт в активный слой, на экран выводится программный композит; история
  хранит снимки всего документа (слои + активный), поэтому Undo/Redo покрывает
  и рисование, и операции слоёв. Панель `.paint-layers` с `.paint-layer`,
  кнопками add/duplicate/delete/up/down/rename и ползунком opacity.
  PNG открывается одним слоем, сохранение — композит. Clear и ластик по-старому
  заливают активный слой белым.
- 0.13, шаг 5: Paint сохраняет/экспортирует PNG и JPEG (`.paint-format`,
  `.paint-quality` 10–100%, JPEG-качество идёт в `toDataURL("image/jpeg", q)`,
  прозрачность сплющивается на белый), открывает JPEG по сигнатуре
  (`detectImageKind`/`hasJpegSignature` в `src/vfs/binary.ts`). Ассоциации
  `jpg`/`jpeg` → `paint`; File Manager показывает превью PNG/JPEG/GIF/WebP.
- 0.13, шаг 6: Clock/Calendar получил события (`.clock-events`,
  `.clock-event-form`, `.clock-event-list`): создание/редактирование/удаление
  (заголовок, дата, необязательное время, заметка), метки дней
  `.clock-day-has-events` + `data-events`, список ближайших (до 5) событий.
  Хранение — `ctx.storage` профиля, ключ `calendarEvents`:
  `{ version: 1, events: [...] }`; при чтении принимается и старый голый
  массив (миграция при загрузке/сохранении). Удаление подтверждается
  host-диалогом.
- 0.13, шаг 7: новое приложение `media` (Media Viewer, системное, без
  desktop-иконки): изображения PNG/JPEG/WebP/GIF (zoom ±25%, fit, поворот на
  90°, перелистывание поддерживаемых файлов в папке) и аудио MP3/WAV/OGG
  (play/pause, seek, громкость) через Blob URL. Формат определяется по magic
  байтам (`detectImageKind`/`detectAudioKind`), для неподдерживаемых и
  несовпадающих файлов — понятная ошибка `.media-error`. Ассоциации
  `webp`/`gif`/`mp3`/`wav`/`ogg` → `media`; PNG/JPEG по-прежнему открываются
  в Paint, но открываются и в Media через Open With/диалог. `media` добавлен в
  `PINNABLE_APP_IDS` и i18n-неймспейс `media`.

## 4. Архитектурная карта

- `src/main.ts` — boot handoff, регистрация приложений, WM, persistence,
  показ shell/WM, power-off экран, routing `APP_OPEN_EVENT`/`FILE_OPEN_EVENT`
  (с учётом file associations), PWA-регистрация.
- `src/boot/` — загрузка, BIOS POST, логотип, skip/auto-continue.
- `src/vfs/` — VFS-типы/лимиты, бинарные хелперы, `MemoryVfs`, `IndexedDbVfs`
  (manifest v3 в IndexedDB + `BlobStore`: `OpfsBlobStore`/`IndexedDbBlobStore`,
  store `backups` для копий миграции), `host-folder.ts` (реальная папка через
  File System Access), `archive.ts` (ZIP/TAR import/export), `history.ts`
  (история версий), рекурсивные copy/move и transfer-progress в `memory.ts` /
  `idb.ts`, recycle-хранилище, реестр миграций снапшотов.
- `src/shell/` — парсер, команды и реестр команд с метаданными/правами
  (`commands/registry.ts`, `commands/catalog.ts`, `permissions.ts`), локальные
  и системные утилиты (через `ShellContext.system: SystemApi`), batch-скрипты
  (`batch.ts`), фоновые задачи (`tasks.ts`, `abort.ts`), история, `TerminalIO`,
  completion, clipboard, `state.ts` (сохранённые env/aliases).
- `src/wm/` — окна, desktop, taskbar, Start menu, layout, контекстные меню,
  toasts, переключение окон, snapping.
- `src/apps/` — реализации приложений; `index.ts` регистрирует их.
- `src/sdk/` — публичный App SDK: типы, `defineApp`, реестр внешних
  приложений, `installExternalApps`, additive 1.1 `.dapp`-загрузка/мост
  разрешений; `docs/APP_SDK.md`, `examples/hello-sdk-app.ts`,
  `examples/sandbox-hello.dapp.json`, `examples/load-sandbox-app.ts`.
- `src/dapps/` — формат `.dapp` для 1.1: валидация manifest, JSON/ZIP-парсер
  (`docs/DAPP_FORMAT.md`), профильный реестр и версионированное per-app
  storage (`docs/DAPP_REGISTRY.md`), менеджер разрешений и guard-обёртки
  сервисов (`docs/DAPP_PERMISSIONS.md`), iframe-песочница и broker
  (`docs/DAPP_SANDBOX.md`), state hub активного runtime
  (`runtime-instance.ts`); UI управления — Settings → Applications
  (`docs/DAPP_MANAGEMENT.md`).
- `src/settings/` — настройки v2 + миграция v1, темы, время, backup, reset,
  календарь.
- `src/kernel/` — `AppRegistry`, типы `AppContext`, event bus и host-сервисы
  (`services.ts`: storage/settings/dialogs/bus, файловые диалоги VFS,
  фабрика `createAppServices`), `file-clipboard.ts` и `file-drag.ts`.
- `src/profiles/` — реестр локальных профилей, активный профиль, namespace
  ключей и имена IndexedDB (включая `profileDappDbName()` для `.dapp`).
- `src/i18n/` — неймспейсы словарей EN/RU и `t()`.
- `src/pwa/` — install prompt и update/offline баннеры.
- `scripts/verify-acceptance.mjs` — большой сквозной сценарий в Chromium.
- `scripts/verify-offline.mjs` — offline reload + update banner flow.
- `scripts/capture-screenshots.mjs` — README-скриншоты и дымовая проверка
  запуска/переключения shell → GUI.
- `docs/screenshots/` — PNG для README.
- `tests/*.test.ts` — Vitest + jsdom; `tests/i18n.test.ts`,
  `tests/system-apps.test.ts`, `tests/pwa.test.ts`.

## 5. Важные решения и ловушки

- Спецификации (`HARNESS_PROMPT.md`, `*_SPEC.md`) содержат актуальные блоки
1.0/1.2/1.3; текущий продукт уже 1.3.0.
- Версия в коде размазана по многим файлам. При следующем бампе проверяй
  `rg "0\\.8\\.0|DeskWeb 0\\.8|v0\\.8"` (и аналогично для новой версии);
  обновляй `package.json`, `index.html`, `src/boot/post.ts`, `src/i18n/`,
  About/Terminal, seed README, тесты и `scripts/verify-*.mjs`.
- VFS хранит байты; текст читается/пишется через `readFile`/`writeFile`
  (UTF-8), бинарные данные — через `readBinary`/`readBlob`/`writeBinary`.
  Paint сохраняет настоящий PNG, File Manager показывает его через Blob URL.
  File Manager: `.png` → Paint, остальные файлы → Notepad.
- `File Manager` delete перемещает элементы в корзину; `C:\.deskweb-recycle`
  скрыта в корневом `ls`, но доступна по прямому пути. Shell `del` теперь тоже
  переносит файлы туда (каталоги по-прежнему не удаляет). Сброс VFS удаляет
  корзину, потому что она часть VFS.
- Settings хранит `deskweb.settings.v3` (миграция из `v2`/`v1`); VFS-раскладка
  — `deskweb.wm.layout` (формат v2 с `desktopId`/`args`/`desktops`); история
  shell — `deskweb.shell.history`; env/aliases — `deskweb.shell.state`;
  recent Notepad — `deskweb.notepad.recent`. Для не-Default профиля все ключи
  получают префикс `deskweb.profile.<id>.`; активный профиль —
  `deskweb.profile.active.v1`.
- Профиль Default использует прежнюю БД IndexedDB `deskweb` и прежние ключи,
  поэтому старые данные не теряются; удаление профиля удаляет его ключи и
  отдельную БД. Переключение профиля перезагружает страницу, поэтому
  `initPersistence` снимается перед сменой активного id — иначе pagehide
  сохранил бы layout старого профиля под новым ключом.
- File associations лежат в `settings.fileAssociations` (`txt`→notepad,
  `png`→paint по умолчанию), pin-приложения — в `settings.pinnedApps`.
Snapshot VFS и IndexedDB-манифест имеют версию 3. Snapshot содержит
`format: "deskweb.vfs"` и `encoding: "base64"`; цепочка
`registerVfsMigration(1→2→3)` сохраняет v1/v2-бэкапы. Манифест v3 содержит
`blobStore: "opfs" | "indexeddb"`; manifest v2 (в том числе 1.1 без поля
`blobStore`) читается и мигрирует в v3 после записи `VfsMigrationBackup` в
store `backups`. При будущей схеме v4 зарегистрируй миграцию
`registerVfsMigration(3, ...)`, верни в ней фиксированный `version: 4` (не
текущую константу) и подними `VFS_SNAPSHOT_VERSION`/`MANIFEST_VERSION`.
- `exit` в полноэкранном shell показывает power-off экран; `exit` в Terminal
  закрывает окно Terminal. GUI `Shutdown` возвращает в DOS-shell.
- `Alt+Tab`, `Alt+F4`, `Meta` в Windows обычно перехватываются ОС/браузером.
  Браузер-безопасные дубли: `Alt+Q` / `Shift+Alt+Q` (цикл окон), `Alt+W`
  (закрыть), `F1` (Start menu).
- Язык интерфейса переключается в Settings без reload: WM обновляет chrome,
  заголовки и вызывает `onLanguageChange()` у открытых приложений.
  BIOS/POST, уже напечатанный вывод shell, shell-ошибки и имена файлов остаются
  английскими.
- Два одновременно живых Shell (fullscreen и Terminal) не синхронизируют
  env/aliases в реальном времени: состояние загружается при создании и
  сохраняется после каждой строки, побеждает последняя запись.
- При soft-wrap номера строк Notepad могут неточно выравниваться на сложных
  переносах; при >2000 строк используется fallback по логическим строкам.
- PWA: `registerType: "prompt"`, `injectRegister: false`. Не возвращай
  autoUpdate без проверки `verify:offline`.
- `RELOAD_REQUEST_EVENT` всё ещё нужен для VFS backup/reset; не удаляй его
  обработчик в `main.ts` при работах над языком.
- Пустой canvas-backend jsdom заглушен в `tests/setup.ts` (возвращает `null`),
  чтобы тесты не печатали предупреждения `getContext is not implemented`.
- `verify:acceptance` должен оставаться зелёным; при добавлении приложений
  обновляй списки appIds, desktop/start menu, ожидания заголовков и i18n.

## 6. Известные ограничения / кандидаты на доработку

- Аккаунтов нет: профили — пространства данных, а не аутентификация; данные
  не шифруются, переключение профиля без пароля. Реальная граница
  безопасности — учётная запись ОС + профиль браузера.
- Сети нет: два ПК с DeskWeb — независимые копии IndexedDB; синхронизации
  нет, перенос только через backup/export VFS. Серверный трек (2.1+)
  описан в `docs/ROADMAP.md`.
- Внешние SDK-приложения исполняются в контексте страницы с полным доступом;
  безопасны только для доверенного кода. До каталога (1.1) обязательны
  песочница и permission model. На шаге 1 добавлен только безопасный
  парсер/валидатор `.dapp`: установка, права и песочница ещё не реализованы.
- Remote и GitHub Pages деплой настроены; PR-процесс пока не использовался.
  CI гоняет acceptance в Chromium и Firefox; a11y/perf/offline — в Chromium.
  Ручной прогон Edge/Safari не выполнялся (см. `docs/CROSS_BROWSER.md`).
- Точную модель CPU браузер не отдаёт: только `hardwareConcurrency` и
  приблизительный `deviceMemory`.
- Статический UI и ошибки VFS/shell локализованы; уже напечатанный вывод shell
  и имена файлов остаются английскими.
- `more` — упрощённый пейджер; `tree`/`find` имеют лимиты.
- Папки в корзине копируются рекурсивно, так как `vfs.copy/move` для каталогов
  не используется.
- Импорт файлов с хоста записывает байты в VFS (MIME берётся из `File.type`
  или расширения); PNG/data URL больше не используется.
- Live-язык не перерисовывает уже открытые контекстные меню, временные ошибки
  внутри открытых диалогов и уже напечатанный shell-вывод.
- Paint: ластик рисует белым; история Undo/Redo в памяти; открываются PNG/JPEG.
- Settings/VFS reset перезагружает страницу; переключение языка больше не
  требует reload.
- System apps (`taskmgr`, `clock`, `recycle`, `media`) доступны из Start menu, но
  не имеют desktop-иконок.
- Смена профиля перезагружает страницу; несохранённый текст в открытых
  приложениях при этом не восстанавливается (сессия восстанавливает окна и
  их аргументы, а не внутреннее состояние приложений). Файловый буфер
  существует только в памяти вкладки.
- VFS закрывает гонку debounce: `flushSync()` сохраняет pending-снапшот в
  `localStorage` на `pagehide`/`beforeunload`/`visibilitychange`, а
  `IndexedDbVfs.create()` восстанавливает его при следующем запуске; acceptance
  больше не ждёт `sleep(300)` перед reload (см. `docs/RELIABILITY.md`).
- OPFS blob-store: каждая фиксация создаёт новые blobs и после записи
  манифеста удаляет старые (инкрементального diff пока нет). Если манифест уже
  указывает на OPFS, а OPFS затем стал недоступен, `create()` не читает его
  через IDB-fallback и не перезаписывает: boot уходит в `MemoryVfs`, данные
  остаются в OPFS до восстановления доступа. Fallback на IDB применяется для
  новых БД и ранее IDB-хранимых blobs.
- Копии миграции VFS лежат в IndexedDB store `backups` (у каждой профильной
  БД свой); UI для их просмотра пока нет. Raw snapshot старой версии или
  inline-v3 снимок из manifest/backup можно восстановить через импорт
  backup-файла (`restoreVfsFromBackup`/`importJson`).
- Host-папка: браузер отдаёт только имя выбранной папки и относительный путь
  внутри неё (не полный путь ОС); read-write умеет создавать/копировать новые
  файлы с уникальными именами, но пока не перезаписывает, не переименовывает и
  не удаляет существующие файлы на диске. Нативный picker не проверяется
  автоматическими тестами.
- Архивы: ZIP-экспорт stored-only и без пустых каталогов; импорт ZIP/TAR не
  перезаписывает существующие файлы (возвращает `E_ALREADY_EXISTS`) и ограничен
  256 файлами / 16 MiB на файл / 32 MiB всего. TAR-ссылки, устройства и другие
  специальные записи отклоняются; поддерживаются обычные файлы, каталоги,
  USTAR/GNU long name/PAX.
- История версий хранится в скрытом VFS-каталоге `.deskweb-versions` одним
  JSON-индексом с base64-данными; лимит — 10 версий на путь. История входит в
  VFS backup, но не следует за переименованием/перемещением файла (остаётся
  у старого пути). Удалённые файлы доступны через History без выбора файла;
  восстановление в отсутствующий родительский каталог вернёт `E_NOT_FOUND`.
- Каталоги: copy/move поддерживают вложенность, прогресс считает только файлы
  (пустой каталог — `total: 0`), отмена/ошибка не оставляют частичную цель.
  Слияние с уже существующим целевым каталогом не выполняется
  (`E_ALREADY_EXISTS`); перенос каталога в себя запрещён. `IndexedDbVfs`
  проверяет `flush()` после copy/move: квота/ошибка сохранения откатывает
  дерево и возвращает `E_QUOTA`/`E_IO`; существующий persist-error warning
  показывает баннер. В `MemoryVfs` квоты нет.
- Виртуальных столов не больше 9; удаление стола закрывает его окна. При
  выключенном `restoreSession` окна не создаются, но сохранённая раскладка не
  стирается.
- Спецификации `*_SPEC.md` и `HARNESS_PROMPT.md` актуализированы в 1.0
  (блоки «Актуализация 1.0»).

## 7. Правила работы

1. Сначала прочитай этот файл, затем релевантные `*_SPEC.md` и код.
2. Не меняй `.md`-спецификации без явной просьбы пользователя.
3. Не ломай существующие селекторы, CSS-классы, data-атрибуты и 335
   браузерных проверок.
4. После изменений запускай:
   `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test` и
   `pnpm build`; для пользовательских сценариев — `pnpm verify:acceptance`,
   для PWA — `pnpm verify:offline`.
5. Коммиты — Conventional Commits (`feat(apps): ...`, `fix(shell): ...`,
   `chore(release): ...`), небольшими осмысленными шагами.
6. Отчёты пользователю — коротко: «Сделано / Тесты / Коммит / Ограничения».
7. Перед крупной задачей проверь `git status --short --branch`.
8. Не оставляй запущенных dev/preview-серверов после проверок.
9. Версию поднимай только по просьбе пользователя; не смешивай бамп версии
   с функциональной доработкой без необходимости.

## 8. Рекомендуемые следующие шаги

1. **0.9.1 — стабилизация (сделано локально):** теги `v0.9.0`/`v0.9.1`, README
   со скриншотами, браузерные E2E в CI, переносимый поиск браузера, исправление
   jsdom-предупреждений.
2. **0.10 — рабочая среда (сделано локально):** поиск в Start menu, pin на
   taskbar, live-язык, сохранение shell env/aliases, recycle для `del`,
   file associations/Open With, импорт с хоста, миграции settings/VFS.
   Remote, демо-деплой и main уже закрыты; осталось: PR-процесс и ручной прогон
   Chrome/Edge/Firefox на реальных ОС.
3. **0.10.x — стабилизация (частично):** закрыты Notepad dirty-open и
   локализация ошибок VFS/shell. Осталось: `*_SPEC.md` всё ещё описывают 0.8.0,
   ластик Paint по-прежнему рисует белым (принятое ограничение).
4. **0.11 → 1.0 — экосистема (направление согласовано 2026-12-22: B + C):**
   платформа с элементами инструмента. Подробный план — `docs/ROADMAP.md`.
   Ближайшая веха — 0.11 «ядро платформы»: сервисы в `AppContext`, App SDK,
   бинарный VFS (схема v2), i18n-неймспейсы. Ветка `release/0.11.0-beige`
   создана от `v0.10.0`. Сервисы AppContext, App SDK и бинарный VFS уже
   внедрены (см. выше), E2E-критерий 0.11 зелёный, релиз 0.11.0 выпущен.
   0.12 «рабочая среда» реализована и выпущена: профили, рабочие столы,
   восстановление сессии, глобальный поиск, файловый буфер/DnD, host-диалоги;
   E2E-критерий 0.12 зелёный. 0.13 «приложения» реализована и выпущена:
   вкладки и Markdown в Notepad, Find in Files, слои и JPEG в Paint,
   события Календаря, Media Viewer; E2E-критерий 0.13 зелёный (блок
   «0.13 applications» в `verify:acceptance`). Веха 1.0 «стабилизация и
   публичный релиз» завершена: SDK v1 и форматы данных заморожены, все шаги
   закрыты (см. `docs/ROADMAP.md`, раздел 1.0), релиз 1.0.0 выпущен.
5. **После 1.0 — 1.1 → 2.3:** подробный план, оценки и сроки —
   `docs/ROADMAP.md`. Веха 1.1 (`.dapp`, permissions, песочница, SDK 1.1)
   завершена: 7/7 шагов, релиз 1.1.0 «Amber», тег `v1.1.0`, Pages проверен.
   Веха 1.2 «VFS 2» завершена: 7/7 шагов, релиз 1.2.0 «Amber», тег
   `v1.2.0`, Pages проверен. Веха 1.3 «Workspace UX» завершена: 7/7 шагов,
   релиз 1.3.0 «Amber», тег `v1.3.0`, Pages проверен. Веха 1.4 «скин Windows
   3.11 (Service Pack 1, часть 1)» завершена: 7/7 шагов, релиз 1.4.0 «Amber»,
   тег `v1.4.0`, Pages проверен. Веха 1.5 «Terminal 2.0 (Service Pack 1,
   часть 2)» завершена: 7/7 шагов, релиз 1.5.0 «Amber», тег `v1.5.0`, Pages
   проверен; Service Pack 1 завершён. Тестовая политика вехи 1.5 была
   минимальной (1–2 unit-теста на шаг + один E2E в шаге 7). Далее
   1.6 «Витрина приложений», 1.7 локальные аккаунты и шифрование, 2.1–2.3
   Server Edition и синхронизация.

## 9. Полезные команды

```powershell
# запуск
pnpm dev

# полный локальный quality gate
pnpm check

# production + offline/PWA
pnpm build
pnpm preview
pnpm verify:offline

# большой браузерный сценарий
pnpm verify:acceptance

# пересъёмка README-скриншотов
pnpm screenshots

# состояние репозитория
git status --short --branch
git log --oneline -8
```
