# Надёжность хранилища и запуска DeskWeb 1.1

Этот документ описывает, как DeskWeb ведёт себя при сбоях хранилища и
обновления, и какие тесты это закрепляют.

В 1.1.0 отдельная профильная IndexedDB-база `.dapp` (схема v2) хранит
установленные пакеты, версионированный per-app storage и гранты прав.
Повреждённые записи метаданных пропускаются при загрузке, повреждённый payload
даёт `corrupt-package`, а ошибки квоты/записи возвращаются как
`storage-failed`. `verify:offline` на релизе 1.1.0 прошёл: офлайн-reload,
обновление SW и сценарий сбоя регистрации service worker остаются зелёными.

## Гарантии записи VFS

- Основное хранилище — IndexedDB (`IndexedDbVfs`, БД `deskweb` v2:
  manifest в `fs/root`, байты в `blobs`); при недоступном IndexedDB
  используется `MemoryVfs`.
- Обычные изменения дерева пишутся в IndexedDB с debounce 200 мс.
  `flush()` пишет немедленно и теперь **возвращает ошибку**, если запись не
  удалась (раньше ошибка только логировалась). Планировщик debounce ловит свою
  ошибку, поэтому она не превращается в unhandled rejection.
- **Закрытие гонки немедленного reload/закрытия вкладки.** Перед
  `pagehide`/`beforeunload`/`visibilitychange` координатор
  `src/persistence/desktop.ts` вызывает синхронный `flushSync()` у
  `IndexedDbVfs`. Он сохраняет актуальный снапшот VFS в `localStorage` под
  ключом `deskweb.vfs.pending.<dbName>` (только если изменения ещё не
  записаны в IndexedDB и снапшот ≤ 2 млн символов). При следующем запуске
  `IndexedDbVfs.create()` загружает этот pending-снапшот, записывает его в
  IndexedDB и удаляет ключ. Если снапшот повреждён, он игнорируется, а данные
  читаются из IndexedDB. Если снапшот слишком велик или `localStorage`
  переполнен, остаётся обычный асинхронный flush (best-effort) и выводится
  предупреждение в консоль.
- Pending-ключ удаляется только после успешной записи версии не старше
  сохранённой (внутренние `mutationVersion`/`persistedVersion`), поэтому
  поздний успешный flush не может стереть более свежий pending-снапшот.
- В acceptance-сценарии проверка внешнего SDK-приложения теперь делает
  `reload()` сразу после записи, без `sleep(300)`.

## Понятные ошибки пользователю

Новый баннер `SystemNoticeBanner` (`src/pwa/notices.ts`, стили
`.system-notice-banner` в `src/styles/pwa.css`) — постоянное уведомление с
`role="alert"`, `aria-live="assertive"`, кнопкой закрытия; не скрывается по
таймеру. Тексты EN/RU в `src/i18n/namespaces/core.ts`:

| Событие | Как попадает в UI | Ключ i18n |
| --- | --- | --- |
| IndexedDB недоступен, boot перешёл на MemoryVfs | `BootOptions.onNotice("vfs-memory")` | `storage.indexedDbUnavailable` |
| Повреждённый снапшот/манифест VFS | `IndexedDbVfs` → `onWarning({kind:"corrupted"})` → boot notice | `storage.corruptedData` |
| Ошибка записи (квота, закрытая БД и т.п.) | `IndexedDbVfs.flush()`/debounce → `onWarning({kind:"persist-error"})` → boot notice | `storage.persistFailed` |
| Не удалось зарегистрировать service worker | `onRegisterError` в `src/main.ts` | `pwa.registerFailed` |

При повреждённых данных VFS не падает: бэкенд стартует с чистым seed-деревом
и сразу перезаписывает повреждённый манифест (`needsRewrite`), чтобы
следующий запуск был чистым. Ошибка записи после восстановления из
pending/миграции не роняет boot: дерево остаётся в памяти, а пользователь
видит баннер.

## Backup / restore

- `restoreVfsFromBackup()` (`src/settings/backup.ts`) импортирует JSON и
  дожидается `flush()`; ошибка flush теперь возвращается как `E_IO` с
  сообщением, а не теряется — Settings показывает `restoreFailed`.
- `resetVfsToFactorySeed()` (`src/settings/resets.ts`) аналогично
  обрабатывает ошибку flush.
- Round-trip `exportJson → изменить VFS → restoreVfsFromBackup` и отказ на
  повреждённом JSON покрыты `tests/reliability.test.ts`; полный сценарий
  скачивания/восстановления из Settings — в `verify:acceptance`.

## Service worker

- `registerType: "prompt"`: новая версия не применяется молча; баннер
  обновления предлагает Reload/Later (`verify:offline`).
- Ошибка регистрации service worker не блокирует запуск: приложение
  стартует, показывает `SystemNoticeBanner`, а `verify:offline` отдельным
  контекстом с подменённым `ServiceWorkerContainer.register` проверяет и
  баннер, и успешный boot.
- Офлайн-повторная загрузка после первой установки остаётся зелёной.

## Тесты

- `tests/vfs.test.ts`:
  - восстановление из синхронного pending-снапшота после «немедленного
    reload»;
  - ошибка квоты: `flush()` отклоняется, `onWarning` получает
    `persist-error`;
  - повреждённый манифест: предупреждение `corrupted`, свежее дерево,
    самовосстановление БД;
  - повторная миграция: открытие v1-снапшота, затем ещё два открытия без
    потери и повторной миграции.
- `tests/boot.test.ts`: fallback на MemoryVfs и повреждённые данные
  уведомляют хост через `onNotice`, boot при этом завершается.
- `tests/reliability.test.ts`: backup/restore round-trip, повреждённый
  backup, поведение `SystemNoticeBanner`.
- `scripts/verify-acceptance.mjs`: внешнее SDK-приложение переживает reload
  без ожидания debounce.
- `scripts/verify-offline.mjs`: неудачная регистрация SW не блокирует boot и
  показывает понятное уведомление.
