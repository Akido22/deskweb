# Разрешения `.dapp`

Статус: шаг 3 вехи 1.1 (подключено на шагах 4–5). Модель прав
(`src/dapps/permissions.ts`) и проверяющие обёртки сервисов
(`src/dapps/service-guards.ts`) используются sandbox RPC-broker и подключены
к WM через `DappRuntime`; управление правами — чекбоксы в Settings
(`docs/DAPP_MANAGEMENT.md`). Существующие встроенные приложения и доверенные
host-приложения v1 продолжают работать без проверок `.dapp`.

## Запрос и выдача

- `permissions` в manifest — только **запрос** приложения. Парсер и установка
  ничего не выдают.
- Новое приложение получает пустой набор грантов. Все семь прав по умолчанию
  запрещены; `network` не следует из наличия `network` в manifest и не
  выдаётся вместе с другими правами.
- `request(appId, permissions?)` проверяет, что права запрошены manifest, и
  возвращает только ещё не выданные. Сам вызов ничего не разрешает. Без
  второго аргумента возвращает все ожидающие права приложения.
- `grant(appId, permissions)` — явное решение пользователя (UI вызывает его
  после подтверждения). Выдать можно только право из текущего manifest;
  неизвестное право → `invalid-permission`, незапрошенное → `not-requested`.
- `deny(appId, permissions)` — явный отказ; снимает грант, если он был.
- `revoke(appId, permission)` — отзыв одного права; возвращает `true`, только
  если грант существовал. `revokeAll(appId)` снимает все гранты.
- `assert(appId, permission)` — синхронная проверка для сервисов; бросает
  `DappPermissionError` с `code: "permission-denied"`, `appId` и
  `permission`. `isGranted()` — не бросающий вариант для UI.

```ts
import { DappPermissionManager } from "../src/dapps";

const permissions = await DappPermissionManager.create(registry);
const pending = permissions.request(appId); // показать пользователю
if (pending.length > 0 && userApproved) {
  await permissions.grant(appId, pending); // только после явного согласия
}
permissions.assert(appId, "vfs.read"); // на каждом вызове сервиса
await permissions.revoke(appId, "clipboard");
permissions.dispose();
```

Гранты — это только право вызвать сервис. Запуск/открытие приложения всё ещё
зависит от `enabled` реестра и будущей песочницы; включение приложения не
выдаёт его разрешения.

## Хранение и жизненный цикл

Гранты лежат в той же профильной IndexedDB-базе, что реестр и storage
(`deskweb-dapps` / `deskweb-dapps-profile-<id>`, версия схемы
`DAPP_DB_VERSION = 2`), в store `permissions`:

| Ключ | Значение |
| --- | --- |
| `appId` | `{ version: 1, granted: DappPermission[] }` |

Изоляция профилей и очистка при удалении профиля наследуются от базы.
`DAPP_PERMISSION_RECORD_VERSION = 1` — версия записи грантов, независимая от
версии IndexedDB.

- `DappPermissionManager.create(registry)` открывает базу реестра, загружает
  записи, отбрасывает неизвестные/повреждённые записи и подписывается на
  изменения реестра.
- `update` пакета, удаливший право из manifest, немедленно делает грант
  недействительным (`isGranted`/`assert` сверяют текущий manifest), а
  `sync()` удаляет его из памяти и базы. Если право позже вернуть в manifest,
  старый грант не воскресает.
- `uninstall` удаляет запись грантов в той же транзакции, что метаданные,
  payload и storage. После повторной установки приложение снова стартует без
  разрешений.
- Успешный `grant` сначала записывается в базу и только затем попадает в
  память; ошибка записи не оставляет выданного права (`storage-failed`).
  `revoke`/`deny`/`revokeAll` при ошибке записи всё равно снимают право в
  памяти и сообщают `storage-failed`.
- `subscribe(listener)` получает `{ appId, reason, granted, revoked, current }`
  после успешных изменений и очистки `sync`; `dispose()` отписывается от
  реестра и закрывает соединение с базой. После `dispose()` `assert` даёт
  `storage-unavailable`.

Ошибки: `DappPermissionError` с кодами `invalid-app-id`, `invalid-permission`,
`app-not-installed`, `not-requested`, `permission-denied`,
`storage-unavailable`, `storage-failed`.

## Проверка сервисов

`guardDappServices(permissions, appId, host)` принимает `DappHostServices`
(`vfs`, `storage`, `dialogs`, `clipboard`, `notifications`, `network`) и
возвращает обёртки той же формы. Каждый вызов сначала вызывает
`permissions.assert`, затем делегирует реальному сервису. Проверка не
кэшируется: отзыв гранта действует на уже выданный handle при следующем же
вызове.

| Право | Что требует проверки |
| --- | --- |
| `vfs.read` | `readFile`, `readBinary`, `readBlob`, `exists`, `stat`, `ls`, `exportJson`; вместе с `vfs.write` — `copy`, `move` |
| `vfs.write` | `writeFile`, `writeBinary`, `mkdir`, `rm`, `importJson`, `clear`; вместе с `vfs.read` — `copy`, `move` |
| `dialogs` | `confirm`, `alert`, `prompt`, `openFile`, `saveFile` |
| `storage` | `get`, `set`, `remove`, `clear`, `getVersion`, `migrateTo` |
| `clipboard` | `DappClipboard.readText`, `writeText` |
| `notifications` | `DappNotifications.show` |
| `network` | `DappNetwork.fetch` (только явный грант `network`) |

`Vfs.normalize()` — чистая нормализация пути без чтения/записи данных, поэтому
она не требует права. Отказ в разрешении на VFS- или другом сервисе — это
отклонённый Promise (или синхронное исключение для `notifications.show`) с
`DappPermissionError`, а не `Vfs` `Result`: проверка происходит до вызова
реального сервиса и не маскируется под файловую ошибку.

Обёртки используются broker из `sandbox-broker.ts` (см.
`docs/DAPP_SANDBOX.md`). Они сами по себе не являются песочницей; изоляцию
обеспечивает iframe с opaque origin и CSP.

## Проверки

- `tests/dapp-permissions.test.ts` — пустые гранты по умолчанию, `request` без
  выдачи, whitelist/manifest-ограничения, явный `network`, `grant`/`deny`/
  `revoke`/`revokeAll`, reload, очистка при update/uninstall, изоляция
  профилей, повреждённые записи и закрытый менеджер.
- `tests/dapp-service-guards.test.ts` — отказ на каждом методе до гранта,
  матрица VFS read/write, диалоги/storage/clipboard/notifications, явный
  сетевой грант, повторная проверка после отзыва и отсутствие вызова
  underlying-сервиса при отказе.
