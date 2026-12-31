# Архитектура DeskWeb 1.5 «Amber»

DeskWeb — локальное веб-приложение без бэкенда. Обычный рантайм не использует
сеть, кроме загрузки статики и service worker; установка пакета по URL и
`.dapp network.fetch` выполняются только по явному действию/разрешению
пользователя. Всё состояние живёт в браузере: манифест VFS и остальные
метаданные — в IndexedDB, байты файлов — в OPFS (с fallback в IndexedDB),
настройки/история/раскладка — в `localStorage`. Публичный вход приложений —
App SDK (`src/sdk/`, см. `docs/APP_SDK.md`).

## Слои и модули

| Слой | Каталог | Ответственность |
| --- | --- | --- |
| Boot | `src/boot/` | BIOS/POST, логотип, инициализация VFS/shell/apps, `Press ENTER`, передача в shell |
| Kernel | `src/kernel/` | `AppRegistry`, `AppContext`, типы `AppDefinition`/`AppInstance`, event bus, host-сервисы (`services.ts`), файловый буфер и drag |
| VFS | `src/vfs/` | Пути, лимиты, `BaseVfs`, `MemoryVfs`, `IndexedDbVfs`, recycle, миграции снапшотов, `BlobStore`/`OpfsBlobStore`/`IndexedDbBlobStore`, `host-folder` (File System Access), `archive` (ZIP/TAR), `history` (версии), бинарные хелперы |
| Shell | `src/shell/` | Парсер (`;`, `&&`, `|`, `>`), реестр команд с метаданными/правами (`commands/registry.ts`, `commands/catalog.ts`), команды, batch-скрипты (`batch.ts`), фоновые задачи (`tasks.ts`), история, env/aliases, дополнение, `TerminalIO`, права (`permissions.ts`) |
| WM | `src/wm/` | Окна, Pointer Events drag/resize/snap (mouse/touch/pen), taskbar (адаптивная/компактная), Start menu, system menu и menu bar (`windowmenu.ts`), keyboard-accessible context menu (`contextmenu.ts`), ярлыки рабочего стола (`shortcuts.ts`, `shortcut-dialog.ts`), Program Manager (`program-manager.ts`), desktops с собственными обоями, layout, toasts (включая action-toast), switcher |
| UI | `src/ui/` | Собственные пиксельные SVG-иконки 16/32 (16-цветная палитра, inline `<rect>`, emoji-fallback для внешних приложений) |
| Apps | `src/apps/` | 12 встроенных приложений; `index.ts` — `registerBuiltinApps` |
| SDK | `src/sdk/` | Публичный контракт v1 и additive 1.1: `defineApp`, external registry, `.dapp`-загрузка, permission bridge, `window.DeskWeb`, `SDK_VERSION` |
| Dapps | `src/dapps/` | `.dapp` manifest/контейнеры, профильный реестр, per-app storage, разрешения, iframe-песочница и RPC-broker |
| Settings | `src/settings/` | Схема настроек v3 и миграции, темы, время, file associations, backup/restore, reset, события |
| Sound | `src/sound/` | `UiSoundService`: короткие WebAudio-сигналы без файлов и сети, ленивый AudioContext после жеста |
| Profiles | `src/profiles/` | Реестр профилей, активный профиль, namespaces ключей и имена БД |
| Persistence | `src/persistence/` | Координация `pagehide`/`visibilitychange`: pending-снапшот VFS, flush, layout |
| i18n | `src/i18n/` | Неймспейсы EN/RU, `t()`, live-переключение языка |
| PWA | `src/pwa/` | Install prompt, баннеры update/offline, `SystemNoticeBanner` |
| Styles | `src/styles/`, `src/apps/apps.css`, `src/wm/styles.css` | Палитра, базовые стили, диалоги, a11y, PWA, скин `win311.css`, приложения, WM |

## Shell 2.0 (1.5)

- Команды описаны метаданными (`CommandDefinition`: имя, алиасы, summary, usage,
  категория, permissions, completion) в `src/shell/commands/registry.ts` и
  `catalog.ts`; `help`, `help <cmd>`, `which`, сообщения `Usage:` и Tab-дополнение
  читают реестр. Порядок выполнения: парсер → `executeCommand`/`executePipeline`
  → проверка `permissions` через `ShellContext.hasPermission` → обработчик.
- `ShellContext` несёт `registry`, `runtime` (`runLine`/`expand`), `tasks`,
  `system?: SystemApi`, `signal?: AbortSignal`. `Shell.executeScriptLine`
  выполняет строку без истории и возвращает код выхода — через него работают
  batch-скрипты и фоновые задачи.
- `.bat`/`.cmd` исполняет `src/shell/batch.ts` (лимиты 1000 операторов и
  глубина вызовов 8). `start /b <command...>` создаёт задачу `task-N` в
  `src/shell/tasks.ts`; `tasklist`/`taskkill` видят её через `ShellContext.tasks`.
- Сетевые команды объявляют `permissions: ["network"]`; реальные shell'ы
  (`boot.ts`, `apps/terminal.ts`) передают `permissionCheck:
  isCommandPermissionGranted`, который читает `DeskwebSettings.allowTerminalNetwork`
  (default false) при каждой проверке. `ping` — HTTP-проба через `fetch`
  (таймаут на пробу, `-c`, `-w`), без ICMP/сокетов.

## Поток запуска

1. `index.html` создаёт `window.DeskWeb = { apps: [], registerApp }` до
   загрузки модуля — хост-страница может зарегистрировать внешние приложения.
2. `src/main.ts` применяет сохранённые тему/обои/акцент, поднимает
   PWA-баннеры и `SystemNoticeBanner`, публикует `window.DeskWeb.version`
   (`SDK_VERSION`) через `ensureDeskWebGlobal`. Встроенные приложения
   загружаются отдельным chunk до boot (`await import("./apps")`), поэтому
   entry остаётся небольшим, а регистрация приложений — синхронной.
3. `registerSW({ registerType: "prompt" })` асинхронно регистрирует service
   worker; ошибка регистрации не блокирует запуск и показывает уведомление.
4. `runBoot()` проходит стадии power-on → BIOS POST → logo → detect → ready →
   handoff. На `detect` создаётся VFS (`IndexedDbVfs`, при недоступности —
   `MemoryVfs`), затем `Shell`. О предупреждениях VFS (fallback, повреждённые
   данные, ошибка записи) boot сообщает через `onNotice`.
5. `onReady` в `main.ts`:
   - `registerBuiltinApps(context.apps)` и `installExternalApps(context.apps)`
     (встроенные id имеют приоритет);
   - `registerKnownAppIds(...)` — id установленных приложений становятся
     допустимыми для file associations;
   - `createWindowManager({ vfs, shell, apps })` и `wm.mount(root)`;
   - `initPersistence({ vfs, wm, window })` — подписка на `pagehide`,
     `beforeunload`, `visibilitychange`;
   - показ shell; `win` вызывает `showWindowManager()`, который переносит
     фокус из скрытого shell в активное окно/Start.
6. События `kernelBus`: `APP_OPEN_EVENT` → `wm.open(appId, args)`;
   `FILE_OPEN_EVENT` → `wm.open(resolveFileApp(path), { path })`;
   `POWER_OFF_EVENT` → power-off экран. `RELOAD_REQUEST_EVENT`,
   `WM_RESET_LAYOUT_EVENT`, `PROFILE_SWITCH_EVENT` обрабатываются в `main.ts`.

## Открытие приложения и AppContext

`wm.open(appId, args)` находит `AppDefinition` в `AppRegistry`, вычисляет
geometry, создаёт `WindowView`, собирает `AppContext` (`vfs`, `shell`,
`apps`, `window`, `system`, плюс `createAppServices` → `storage`, `settings`,
`dialogs`, `bus`), вызывает `def.create(ctx)`, монтирует `instance.root` в
`.wm-content`, регистрирует кнопку taskbar и вызывает
`instance.onArgs`/`onFocus`. `focus()` дополнительно переносит DOM-фокус в
окно, если приложение не сфокусировало свой контрол и фокус не находится в
модальном диалоге. `AppDefinition.singleton` при повторном запуске
фокусирует существующее окно и передаёт новые args.

Внешние приложения проходят тот же путь: `window.DeskWeb.registerApp` кладёт
определение в очередь, `installExternalApps` валидирует его через `defineApp`
и регистрирует после встроенных. Дополнительных импортов внутренних модулей
приложению не требуется.

## VFS и персистентность

- Модель: дерево `VfsDirNode`/`VfsFileNode`; файлы хранят байты
  (`Uint8Array`) и MIME. `BaseVfs` реализует операции, лимиты (имя 64,
  глубина 16, 1000 узлов), recycle и сериализацию.
- `MemoryVfs` — копия дерева в памяти; `IndexedDbVfs` — основной бэкенд.
- IndexedDB БД `deskweb` (для не-Default профиля —
  `deskweb-profile-<id>`) версии 3: store `fs` с manifest (`kind:
  "deskweb.vfs.idb"`, `version: 3`, `blobStore`, `root`) под ключом `root`,
  store `backups` для копий перед миграцией и store `blobs` для IDB-fallback.
  Байты адресуются через `BlobStore`: `OpfsBlobStore` держит их в
  `navigator.storage.getDirectory()/deskweb/vfs-<scope>/<blobId>` (scope
  свой для каждой VFS-БД), а `IndexedDbBlobStore` в store `blobs` — fallback
  при отсутствии/отказе OPFS. `blobStore` в манифесте отсутствует у данных
  1.1: они читаются из IDB и при доступном OPFS один раз переносятся.
- Запись: новые blobs → манифест в IDB → удаление неиспользуемых blobs.
  Ошибка до записи манифеста оставляет прежнее состояние; после успешной
  записи манифеста устаревшие blobs удаляются best-effort.
- Запись debounce 200 мс. `flush()` немедленно пишет дерево и возвращает
  ошибку при сбое; ошибка также передаётся в `onWarning` (`persist-error`).
  Перед unload (`pagehide`/`beforeunload`/`visibilitychange`) вызывается
  `flushSync()`: актуальный снапшот (JSON, версия 3) сохраняется синхронно в
  `localStorage` под ключом `deskweb.vfs.pending.<dbName>`. При следующем
  запуске `IndexedDbVfs.create()` предпочитает pending-снапшот, пишет его в
  IndexedDB и удаляет ключ. Ошибка/повреждение данных → seed-дерево,
  предупреждение `corrupted`, немедленная перезапись в IndexedDB.
- Миграции: `VFS_SNAPSHOT_VERSION = 3`; v3 содержит
  `format: "deskweb.vfs"` и `encoding: "base64"` у файлов. Цепочка
  `registerVfsMigration`: v1 (`content`, строки/data URL) → v2 (`data` base64,
  `mime`) → v3 (явные формат/кодировка, пересчитанный `size`). Перед
  автоматической миграцией/перезаписью старого snapshot, pending, manifest v2
  или при смене blob-store в `backups` пишется `VfsMigrationBackup`
  (`source`, `fromVersion`, `snapshot`). Повторное открытие v3 не запускает
  миграцию и не создаёт новую копию.
- Корзина: `C:\.deskweb-recycle`; удаление файлов через File Manager/`del`
  переносит их туда; сброс VFS очищает корзину.
- Реальная папка: `src/vfs/host-folder.ts` использует
  `showDirectoryPicker`/`FileSystemDirectoryHandle` и хранит handle в
  профильной IndexedDB `<vfs-db>-host` (store `mounts`). Это отдельный слой
  над VFS: пути `Host: <имя>\...` отображаются в File Manager, доступ
  проверяется через `queryPermission`/`requestPermission`, запись разрешена
  только в режиме `readwrite`. Без API панель остаётся disabled.
- Архивы: `src/vfs/archive.ts` собирает выбранный файл/папку VFS в stored
  ZIP, а для импорта использует `readDappZip` (общий парсер с `.dapp`) с
  лимитами File Manager и отдельным TAR-парсером (USTAR/GNU long name/PAX).
  Пути проверяются как относительные VFS-имена; импорт делает preflight без
  перезаписи и откатывает созданное при ошибке записи.
- История версий: `src/vfs/history.ts` хранит последние 10 версий каждого пути
  в скрытом `C:\.deskweb-versions\_index.json` (base64-данные). `BaseVfs`
  вызывает запись перед overwrite/delete, copy/move сохраняют перезаписываемую
  цель; File Manager открывает диалог истории для выбранного файла или всех
  последних версий (включая удалённые) и восстанавливает через обычный
  `writeBinary`, создавая новую версию текущего файла.
- Copy/move: `BaseVfs` рекурсивно переносит каталоги, принимает
  `VfsTransferOptions` (`AbortSignal`, `onProgress`) и публикует результат
  только после сборки нового дерева. `IndexedDbVfs` после copy/move ждёт
  `flush()`; при ошибке сохранения/квоте возвращает снимок дерева к прежнему
  состоянию и отдаёт `E_QUOTA`/`E_IO`. File Manager показывает прогресс и
  Cancel для вставки из буфера.

## Настройки, профили и раскладка

- `deskweb.settings.v3` — настройки (тема Beige/Classic Gray/Dark/Windows
  3.11, обои, акцент, язык, `startMode`, `restoreSession`, `sounds`,
  `reducedMotion`, `compactTaskbar`, `programManager`, `allowTerminalNetwork`
  (доступ команд с правом `network`, по умолчанию выключен), раскладка, file
  associations, pinned apps и др.); Settings показывает раздел Windows 3.11 с
  переключателем Program Manager и переключатель сетевого доступа терминала в
  разделе System;
  миграции из v2/v1 выполняются при загрузке. Событие
  `SETTINGS_CHANGED_EVENT` обновляет WM, баннеры и приложения через
  `onLanguageChange`.
- `deskweb.profiles.v1` — реестр профилей; `deskweb.profile.active.v1` —
  активный id. Default использует прежние ключи/БД `deskweb`, остальные —
  префикс `deskweb.profile.<id>.` и БД `deskweb-profile-<id>`. Переключение
  профиля сохраняет layout, делает `flush()`, снимает persistence и
  перезагружает страницу.
- `deskweb.wm.layout` — раскладка WM v2 (`desktopId`, `args`, `desktops` с
  optional `wallpaper`, `activeDesktopId`), запись с debounce; `deskweb.shell.history`,
  `deskweb.shell.state`, `deskweb.notepad.recent` — синхронные ключи;
  `deskweb.desktop.shortcuts` (`{version:1, shortcuts}`) — ярлыки рабочего стола,
  префиксуются по профилю как остальные ключи.
- Backup: `exportJson()` (VFS snapshot v3) → скачивание
  `deskweb-backup.json`; restore — `importJson` + `flush()` с возвратом
  ошибки в Settings. Старые v1/v2 backup-файлы импортируются через цепочку
  миграций. Reset VFS импортирует seed из свежего `MemoryVfs`.

## Событийная модель и i18n

`kernelBus` — простой `EventBus` (`on/off/emit`), используется для
open-app/open-file/power-off; настройки и профили используют DOM
`CustomEvent` (`SETTINGS_CHANGED_EVENT`, `RELOAD_REQUEST_EVENT`,
`WM_RESET_LAYOUT_EVENT`, `PROFILE_SWITCH_EVENT`) для межслойной связи.
Язык: `t(key, params)`; неймспейсы EN/RU лежат в `src/i18n/namespaces/`,
fallback — английские строки.

## PWA и офлайн

`vite-plugin-pwa` (`registerType: "prompt"`, `injectRegister: false`)
генерирует `sw.js` и precache всего production-бандла (JS/CSS/HTML иконки).
`main.ts` показывает баннер новой версии и обновляет приложение только по
кнопке Reload. Офлайн-повторная загрузка проверяется `pnpm verify:offline`;
там же проверяется, что сбой регистрации SW показывает уведомление, но не
блокирует boot. Подробности хранения и сбоев — `docs/RELIABILITY.md`.

## Качество

- Unit-тесты — Vitest + jsdom + fake-indexeddb (`tests/*.test.ts`).
- `verify:acceptance` — сквозной сценарий в браузере (UI, VFS, профили,
  приложения, SDK, backup, dist-путь).
- `verify:a11y` — keyboard-only E2E + axe-core по ключевым экранам
  (`docs/ACCESSIBILITY.md`).
- `verify:perf` — бюджеты размера бандла и таймингов (`docs/PERFORMANCE.md`).
- `verify:offline` — service worker, офлайн-reload, обновление, сбой
  регистрации.
- Кроссбраузерная матрица Chromium/Firefox — `docs/CROSS_BROWSER.md`.

## Границы публичного контракта

`src/sdk/index.ts` — единственный публичный вход приложений. Внутренние
модули (`src/wm`, `src/kernel/services`, `src/vfs` и т.д.) могут меняться без
изменения SDK; типы, которые приложение получает через `AppContext`,
зафиксированы в `docs/APP_SDK.md`. Изменение публичного контракта требует
обновления `SDK_VERSION`, контрактных тестов и `CHANGELOG.md`; в пределах 1.x —
только additive-изменения (см. `docs/APP_SDK.md`).
