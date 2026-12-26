# Надёжность хранилища и запуска DeskWeb — 1.1 и шаги 1–6 вехи 1.2

Этот документ описывает, как DeskWeb ведёт себя при сбоях хранилища и
обновления, и какие тесты это закрепляют.

В 1.1.0 отдельная профильная IndexedDB-база `.dapp` (схема v2) хранит
установленные пакеты, версионированный per-app storage и гранты прав.
Повреждённые записи метаданных пропускаются при загрузке, повреждённый payload
даёт `corrupt-package`, а ошибки квоты/записи возвращаются как
`storage-failed`. `verify:offline` на релизе 1.1.0 прошёл: офлайн-reload,
обновление SW и сценарий сбоя регистрации service worker остаются зелёными.

В шаге 1 вехи 1.2 байты VFS вынесены в `BlobStore`: при поддержке
используется `OpfsBlobStore` (`navigator.storage.getDirectory()/deskweb/vfs-…`),
при отсутствии или отказе OPFS — прежний `IndexedDbBlobStore`. Манифест
по-прежнему лежит в IndexedDB и содержит маркер `blobStore`.

В шаге 2 IndexedDB-база и манифест VFS подняты до версии 3, а JSON-снапшот
получил `format: "deskweb.vfs"` и `encoding: "base64"` у файловых узлов.
Перед автоматической миграцией пишется самодостаточная копия в store
`backups`; повторное открытие уже мигрированной БД копию не дублирует.

В шаге 3 File Manager получил монтирование реальной папки через File System
Access. Handle хранится в профильной БД `<vfs-db>-host`; после reload браузер
может потребовать повторно подтвердить доступ, и приложение показывает
кнопку запроса без автоматического prompt. Запись в read-only отклоняется до
любых операций с диском; read-write копирует только новые файлы с уникальными
именами, не перезаписывая существующие. При удалении профиля host-БД
удаляется. Без `showDirectoryPicker` UI остаётся disabled.

В шаге 4 File Manager экспортирует выбранный файл/папку в stored ZIP и
импортирует ZIP/TAR в текущую папку. ZIP-чтение переиспользует `readDappZip`
с лимитами 256 файлов / 16 MiB на файл / 32 MiB всего; TAR принимает только
обычные файлы и каталоги (плюс USTAR/GNU long name/PAX), отклоняя ссылки,
устройства и специальные записи. До записи проверяются все пути (`../`,
абсолютные, недопустимые имена) и коллизии; существующие файлы не
перезаписываются, а созданные при сбое элементы откатываются.

В шаге 5 история версий хранится внутри VFS в скрытом каталоге
`.deskweb-versions/_index.json` (до 10 версий на путь, base64-байты), поэтому
попадает в backup/restore и snapshot-персистентность. Перед перезаписью или
удалением `BaseVfs` синхронно дописывает версию; сбой записи истории не
блокирует пользовательскую операцию. Восстановление выполняется обычным
`writeBinary` и сохраняет текущее содержимое как новую overwrite-версию.

В шаге 6 рекурсивные copy/move каталогов собирают новое дерево отдельно и
подключают его только после успешного завершения. `AbortSignal` проверяется
перед файлами и после progress-callback; отмена возвращает `E_ABORTED`, не
оставляя цели и не меняя источник. `IndexedDbVfs` после copy/move дожидается
`flush()`: если запись не удалась (включая `QuotaExceededError`), дерево
восстанавливается из снимка до операции и возвращается `E_QUOTA`/`E_IO`;
существующий `persist-error` warning включает понятный баннер. File Manager
показывает прогресс и кнопку Cancel.
## Гарантии записи VFS

- Основное хранилище — IndexedDB (`IndexedDbVfs`, БД `deskweb` v3:
  manifest в `fs/root`), байты — в OPFS через `OpfsBlobStore`, а при
  недоступном OPFS — в store `blobs` через `IndexedDbBlobStore`; при
  недоступном IndexedDB используется `MemoryVfs`.
- Порядок фиксации: новые blobs → манифест → удаление неиспользуемых blobs.
  Если запись blob или манифеста не удалась, прежний манифест и его blobs
  остаются нетронутыми; новые blobs удаляются best-effort. Ошибка очистки
  после успешной фиксации только пишет предупреждение в консоль.
- Манифесты 1.1 без поля `blobStore` и манифесты с `blobStore: "indexeddb"`
  читаются из IndexedDB и мигрируют в v3; при доступном OPFS они также один
  раз переписываются в OPFS, а старые IDB-blobs удаляются после успешной
  фиксации. Если манифест уже указывает на OPFS, но OPFS временно недоступен,
  `create()` завершается ошибкой до перезаписи данных: boot уходит в
  `MemoryVfs`, а манифест и OPFS-файлы остаются для следующего успешного
  запуска.
- **Резервная копия перед миграцией.** Перед перезаписью raw snapshot v1/v2,
  pending старой версии, manifest v2 или при смене blob-store в store
  `backups` добавляется `VfsMigrationBackup`: `kind`, `createdAt`, `source`
  (`snapshot`/`manifest`), `fromVersion` и `snapshot`. Для raw snapshot
  сохраняется исходный документ; для manifest — самодостаточный inline-v3
  снимок, потому что старые blobs могут быть удалены. Запись копии идёт до
  первой записи v3. Если копию сохранить не удалось, `create()` бросает
  ошибку и не переписывает оригинал. После успешной миграции повторное
  открытие v3 не создаёт новых backup-записей.
- Миграция снапшота v1→v2→v3 сохраняет текст, бинарные байты, MIME, размеры
  (пересчитываются из base64) и вложенные каталоги. `importJson` старых
  backup-файлов проходит ту же цепочку в памяти и заменяет VFS только после
  успешного разбора.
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

- `tests/vfs-blob-store.test.ts` (1.2, шаг 1): контракт `OpfsBlobStore`
  put/get/delete/list, reload VFS на OPFS, отказ OPFS → IndexedDB fallback,
  миграция legacy-манифеста в OPFS, запрет перезаписи недоступной OPFS-ФС.
- `tests/host-folder.test.ts` (1.2, шаг 3): feature gate, path-mapping и
  отмена picker без исключения.
- `tests/archive.test.ts` (1.2, шаг 4): ZIP round-trip с вложенным бинарным
  файлом, TAR-импорт, отказ на `../` и запрет перезаписи.
- `tests/history.test.ts` (1.2, шаг 5): retention 10 бинарных версий,
  удаление и восстановление с созданием новой версии.
- `tests/directory-transfer.test.ts` (1.2, шаг 6): рекурсивные copy/move,
  progress/abort без частичной цели, квота с откатом и `E_QUOTA`.
- `tests/vfs.test.ts`:
  - v2→v3 без потери текста, бинарных байтов, MIME и вложенных каталогов;
  - manifest v2: backup до записи v3, затем повторное открытие без новой
    миграции/new backup;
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
